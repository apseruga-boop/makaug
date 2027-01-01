const logger = require('../config/logger');
const db = require('../config/database');
const { DISTRICTS } = require('../utils/constants');
const { usdToUgxRate } = require('./fxRateService');
const {
  getProviderClient,
  getProviderName,
  getTaskModel,
  isLlmEnabled,
  getProviderMeta,
  toProviderFile
} = require('./llmProvider');
const {
  SUPPORTED_AI_LANGUAGES,
  normalizeLanguageCode,
  toCanonicalLanguageCode,
  languageDisplayName,
  languageGuardrail,
  shouldUseEnglishFallback
} = require('../config/languageRegistry');

const INTENTS = [
  'off_plan_search',
  'off_plan_listing',
  'property_search',
  'search_near_me',
  'shared_location_search',
  'apply_filters',
  'save_search',
  'create_alert',
  'property_need_request',
  'property_listing',
  'agent_search',
  'agent_registration',
  'mortgage_help',
  'account_help',
  'saved_properties',
  'support',
  'report_listing',
  'looking_for_property_lead',
  'unknown'
];

const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || 'https://makaug.com').replace(/\/+$/, '');
const WHATSAPP_INTENT_AI_MODE = String(process.env.WHATSAPP_INTENT_AI_MODE || 'fast').trim().toLowerCase();

function getClient(scope = '') {
  return getProviderClient(scope);
}

function normalizeIntent(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (INTENTS.includes(raw)) return raw;
  return 'unknown';
}

function safeNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function cleanText(value, max = 1200) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, max);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyLlmError(error) {
  const msg = String(error?.message || '').toLowerCase();
  if (!msg) return 'unknown';
  if (msg.includes('context') && msg.includes('long')) return 'context_too_long';
  if (msg.includes('rate limit') || msg.includes('429')) return 'rate_limit';
  if (msg.includes('500') || msg.includes('502') || msg.includes('503') || msg.includes('internal server error')) {
    return 'server_error';
  }
  if (
    msg.includes('response_format')
    || msg.includes('json_object')
    || (msg.includes('json') && msg.includes('schema'))
    || (msg.includes('unsupported') && msg.includes('format'))
  ) {
    return 'json_format_unsupported';
  }
  return 'unknown';
}

function stripCodeFence(text) {
  const raw = String(text || '').trim();
  const block = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return block && block[1] ? block[1].trim() : raw;
}

function extractBalancedJsonSnippet(text) {
  const raw = String(text || '');
  if (!raw) return null;

  const opener = raw.search(/[\{\[]/);
  if (opener < 0) return null;

  const stack = [];
  let inString = false;
  let escaped = false;
  const startChar = raw[opener];
  const expectedClose = startChar === '{' ? '}' : ']';

  for (let i = opener; i < raw.length; i += 1) {
    const ch = raw[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{' || ch === '[') {
      stack.push(ch);
      continue;
    }

    if (ch === '}' || ch === ']') {
      const open = stack.pop();
      if (!open) return null;
      const validPair = (open === '{' && ch === '}') || (open === '[' && ch === ']');
      if (!validPair) return null;
      if (!stack.length) {
        const snippet = raw.slice(opener, i + 1).trim();
        if (!snippet.endsWith(expectedClose)) return null;
        return snippet;
      }
    }
  }

  return null;
}

function safeJsonParse(text, fallback = {}) {
  if (text && typeof text === 'object') return text;

  const raw = String(text || '').trim();
  if (!raw) return fallback;

  const candidates = [
    raw,
    stripCodeFence(raw),
    extractBalancedJsonSnippet(raw)
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (_error) {
      // Try next candidate
    }
  }

  return fallback;
}

async function createChatCompletionResilient(client, payload, { preferJson = false } = {}) {
  const basePayload = { ...payload };
  const requestVariants = [];

  if (preferJson) {
    requestVariants.push({
      ...basePayload,
      response_format: { type: 'json_object' }
    });
  }
  requestVariants.push(basePayload);

  const providerMeta = getProviderMeta();
  const provider = providerMeta?.provider || getProviderName() || 'none';

  let lastError = null;
  for (let v = 0; v < requestVariants.length; v += 1) {
    const req = requestVariants[v];
    let retries = 0;

    while (retries <= 2) {
      try {
        return await client.chat.completions.create(req);
      } catch (error) {
        lastError = error;
        const kind = classifyLlmError(error);
        const hasFallbackVariant = requestVariants.length > 1 && v < requestVariants.length - 1;

        if (kind === 'json_format_unsupported' && hasFallbackVariant) {
          break;
        }

        if ((kind === 'rate_limit' || kind === 'server_error') && retries < 2) {
          await sleep(250 * (2 ** retries));
          retries += 1;
          continue;
        }

        if (kind === 'unknown' && hasFallbackVariant && provider !== 'openai') {
          break;
        }

        throw error;
      }
    }
  }

  throw lastError || new Error('LLM completion failed');
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return [value];
}

function listingTypeLabel(type) {
  const key = String(type || '').trim().toLowerCase();
  if (key === 'sale') return 'For Sale';
  if (key === 'rent') return 'To Rent';
  if (key === 'student' || key === 'students') return 'Students';
  if (key === 'commercial') return 'Commercial';
  if (key === 'land') return 'Land';
  return 'Property';
}

function formatUGX(value) {
  const amount = safeNumber(value, 0);
  if (!amount) return 'Price upon application';
  try {
    return `UGX ${amount.toLocaleString('en-UG')}`;
  } catch (_error) {
    return `UGX ${amount}`;
  }
}

function buildIntentLink(intent) {
  const key = normalizeIntent(intent);
  if (key === 'off_plan_search' || key === 'off_plan_listing') return `${PUBLIC_BASE_URL}/off-plan`;
  if ([
    'property_search',
    'search_near_me',
    'shared_location_search',
    'save_search',
    'create_alert',
    'property_need_request',
    'looking_for_property_lead'
  ].includes(key)) return `${PUBLIC_BASE_URL}/#page-sale`;
  if (key === 'property_listing') return `${PUBLIC_BASE_URL}/list-property?mode=online`;
  if (key === 'agent_search') return `${PUBLIC_BASE_URL}/#page-brokers`;
  if (key === 'agent_registration') return `${PUBLIC_BASE_URL}/broker-signup`;
  if (key === 'mortgage_help') return `${PUBLIC_BASE_URL}/#page-mortgage`;
  if (key === 'account_help' || key === 'saved_properties') return `${PUBLIC_BASE_URL}/login`;
  if (key === 'report_listing') return `${PUBLIC_BASE_URL}/#page-report`;
  return PUBLIC_BASE_URL;
}

function buildLocalizedAssistantFallbackText(languageCode, link) {
  const code = normalizeLanguageCode(languageCode);
  const displayName = languageDisplayName(code);
  const copy = {
    en: [
      '*makaug.com* | *Property help*',
      'I can help with search, listing, agents, mortgage guidance, and account help.',
      `🔗 ${link}`,
      'Human support: 0780863394 or info@makaug.com.'
    ],
    lg: [
      '*makaug.com* | *Property help*',
      'Nsobola okukuyamba okunoonya property, okulistinga, okunoonya agent, mortgage, ne account.',
      `🔗 ${link}`,
      'Support: 0780863394 oba info@makaug.com.'
    ],
    sw: [
      '*makaug.com* | *Property help*',
      'Naweza kusaidia kutafuta mali, kuorodhesha mali, kupata agent, mortgage, na akaunti.',
      `🔗 ${link}`,
      'Support: 0780863394 au info@makaug.com.'
    ],
    ac: [
      '*makaug.com* | *Property help*',
      'Aromo konyi me yeny property, keto property, nongo agent, mortgage, ki account.',
      `🔗 ${link}`,
      'Support: 0780863394 onyo info@makaug.com.'
    ],
    ny: [
      '*makaug.com* | *Property help*',
      'Nimbaasa kukuyamba kushaka property, kuhandiika property, kushaka agent, mortgage, na account.',
      `🔗 ${link}`,
      'Support: 0780863394 nari info@makaug.com.'
    ],
    rn: [
      '*makaug.com* | *Property help*',
      `${displayName} translation is not fully available yet, so I will use English rather than guessing another language.`,
      'I can help with property search, listing, agent support, mortgage guidance, and account help.',
      `🔗 ${link}`,
      'Human support: 0780863394 or info@makaug.com.'
    ],
    sm: [
      '*makaug.com* | *Property help*',
      'Nsobola okukuyamba okunoonya property, okulistinga, okunoonya agent, mortgage, ne account.',
      `🔗 ${link}`,
      'Support: 0780863394 oba info@makaug.com.'
    ],
    am: [
      '*makaug.com* | *Property help*',
      'ንብረት መፈለግ፣ መዘርዘር፣ ወኪል ማግኘት፣ mortgage እና account እርዳታ ልረዳዎ እችላለሁ።',
      `🔗 ${link}`,
      'Support: 0780863394 ወይም info@makaug.com.'
    ],
    ar: [
      '*makaug.com* | *مساعدة العقارات*',
      'أستطيع مساعدتك في البحث عن عقار، إدراج عقار، العثور على وكيل، إرشاد mortgage، ومساعدة الحساب.',
      `🔗 ${link}`,
      'الدعم: 0780863394 أو info@makaug.com.'
    ]
  };
  return (copy[code] || copy.en).join('\n');
}

function buildOffPlanAssistantText(intent) {
  if (normalizeIntent(intent) === 'off_plan_listing') {
    return [
      '*makaug.com* | *Off-plan project received*',
      'Thanks very much—your request has been received. A team member will contact you.',
      'Please prepare: project name, location, completion date, brochure, images, construction progress and current sales.',
      `🔗 ${PUBLIC_BASE_URL}/off-plan`
    ].join('\n');
  }
  return [
    '*makaug.com* | *Off-plan projects*',
    'Explore source-attributed new developments, unit prices, payment plans, maps and brochures. Unconfirmed project facts are clearly labelled.',
    `🔗 ${PUBLIC_BASE_URL}/off-plan`
  ].join('\n');
}

function looksLikeWrongNearbyLanguage(languageCode, text) {
  const canonical = toCanonicalLanguageCode(languageCode);
  if (!['rkg', 'rnynk'].includes(canonical)) return false;
  const sample = cleanText(text, 1500).toLowerCase();
  if (!sample) return false;
  return /\b(gushaka|gufasha|umutungo|urubuga|amafoto|ndabona|kwandikisha|mushobora|mukeneye|hamagara|mumbwire|subiza|nimero)\b/.test(sample);
}

async function logAiModelEvent({
  eventType,
  source = 'api',
  inputPayload = {},
  outputPayload = {},
  modelName = null,
  language = null,
  qualityScore = null,
  errorMessage = null,
  actorId = null
}) {
  try {
    const event = await db.query(
      `INSERT INTO ai_model_events (
        event_type,
        source,
        input_payload,
        output_payload,
        model_name,
        language,
        quality_score,
        error_message,
        actor_id
      ) VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7,$8,$9)
      RETURNING id, created_at`,
      [
        cleanText(eventType, 120),
        cleanText(source, 120),
        JSON.stringify(inputPayload || {}),
        JSON.stringify(outputPayload || {}),
        modelName || null,
        language || null,
        qualityScore != null ? safeNumber(qualityScore, null) : null,
        errorMessage ? cleanText(errorMessage, 500) : null,
        actorId || null
      ]
    );
    return event.rows[0] || null;
  } catch (_error) {
    return null;
  }
}

function heuristicIntent(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return { intent: 'unknown', confidence: 0.1, entities: {} };

  if (/(human support|human help|real person|speak to (?:a )?(?:person|human|team)|talk to (?:a )?(?:person|human|team)|call me|contact support|support team)/.test(t)) {
    return { intent: 'support', confidence: 0.74, entities: {} };
  }
  // "set up my account" from somebody with no profile is joining, not a login (16 Dec 2026).
  if (/\b(?:set\s*up|setup|create|open|make|register|start)\s+(?:(?:my|an?|our|the|new)\s+){0,2}(?:makaug\s+)?account\b|\bregister\s+(?:me|with\s+(?:you|makaug)|on\s+makaug)\b|\bsign\s+me\s+up\b/.test(t)
    && !/\b(?:log\s*in|login|logged|sign\s*in|signin|password|otp|code|forgot|reset|locked|access|cannot|can'?t|unable|saved?|favou?rites?|wishlist)\b/.test(t)) {
    return { intent: 'agent_registration', confidence: 0.76, entities: {} };
  }
  if (/(login process|log in process|sign in process|account access|cannot log in|can't log in|password|otp|account|sign in|login|saved|profile)/.test(t)) {
    return { intent: 'account_help', confidence: 0.72, entities: {} };
  }
  if (/\b(?:off[ -]?plan|new development|property development|housing development)\b/.test(t)) {
    if (/\b(?:list|register|add|post|submit|upload|advertise|promote|developer|my project|our project)\b/.test(t)) {
      return { intent: 'off_plan_listing', confidence: 0.91, entities: { listing_type: 'off_plan' } };
    }
    return { intent: 'off_plan_search', confidence: 0.88, entities: { listing_type: 'off_plan' } };
  }
  if (/(register agent|agent registration|sign up as (?:an )?agent|sign up as (?:a )?broker|broker signup|broker sign up|become (?:an )?agent|become (?:a )?broker|join as (?:an )?agent|join as (?:a )?broker|area licence|license|lisensi|licence)/.test(t)) {
    return { intent: 'agent_registration', confidence: 0.72, entities: {} };
  }
  if (/(agent|broker|find agent|realtor|wakala|musomesa)/.test(t)) {
    return { intent: 'agent_search', confidence: 0.65, entities: {} };
  }
  // "newest listings", "show me properties", "most expensive house" are browsing,
  // not someone wanting to post a listing.
  if (/\b(?:newest|latest|recent|new|most expensive|priciest|luxury|top|all|browse|see|show(?: me)?(?: the)?)\s+(?:listings?|properties|property|houses?|homes?|apartments?)\b/.test(t)
    && !/\b(?:my|our)\s+(?:property|house|home|land|listing)\b/.test(t)) {
    return {
      intent: 'property_search',
      confidence: 0.7,
      entities: /\b(?:most expensive|priciest|luxury)\b/.test(t) ? { sort: 'price_desc' } : (/\b(?:newest|latest|recent|new)\b/.test(t) ? { sort: 'newest' } : {})
    };
  }
  if (
    /(list|advertise|post|submit|upload|my property|teeka|kwandika|orodhesha|listing)/.test(t)
    || /\b(?:i|we)\s+(?:want|need|would like|wish)\s+to\s+(?:sell|sale|list|post|upload)\s+(?:my|our)\s+(?:property|house|home|land|plot|farm|apartment|flat|condo|condos|condominium|room|hostel|shop|office|building)\b/.test(t)
    || /\b(?:i|we)\s+(?:want|need|would like|wish)\s+to\s+(?:rent out|let|lease|list|post)\s+(?:my|our)\s+(?:property|house|home|land|plot|farm|apartment|flat|condo|condos|condominium|room|hostel|shop|office|building)\b/.test(t)
    || /\b(?:am|i am|i'm|im|we are|we're)\s+selling\b.{0,140}\b(?:property|house|home|land|plot|plots|farm|apartment|flat|condo|condos|condominium|room|rental|hostel|commercial|shop|office|building)\b/.test(t)
    || /\b(?:selling|sell)\s+(?:my|our|the|a|an)?\s*.{0,100}\b(?:property|house|home|land|plot|plots|farm|apartment|flat|condo|condos|condominium|room|rental|hostel|commercial|shop|office|building)\b/.test(t)
    || /\b(?:njagala|nhenda)\s+(?:okutunda|okupangisa|okuteeka)\b.{0,100}\b(?:ennyumba|ettaka|amaka|property|plot)\b/.test(t)
    || /\b(?:nataka|ninataka)\s+(?:kuuza|kupangisha|kuorodhesha)\b.{0,100}\b(?:nyumba|mali|ardhi|shamba|kiwanja|property)\b/.test(t)
    || /\b(?:ninyenda|nshaka)\s+(?:kugurisha|kukodisa|kuhandiika)\b.{0,100}\b(?:enju|inzu|itaka|obutaka|property|plot)\b/.test(t)
    || /\bamito\s+(?:cato|keto)\b.{0,100}\b(?:ot|ngom|property|plot)\b/.test(t)
    || /(?:ቤቴን|ንብረቴን|መሬቴን).{0,40}(?:መሸጥ|ሽያጭ)/u.test(t)
    || /(?:أريد|اريد).{0,40}(?:بيع|أبيع).{0,40}(?:منزلي|بيتي|عقاري|أرضي)/u.test(t)
  ) {
    return { intent: 'property_listing', confidence: 0.67, entities: {} };
  }
  if (/(support|human|call me|contact)/.test(t)) {
    return { intent: 'support', confidence: 0.64, entities: {} };
  }
  if (/(near me|nearby|my location|share location|shared location|around me)/.test(t)) {
    return { intent: 'search_near_me', confidence: 0.72, entities: { near_me: true } };
  }
  if (/(save search|save this search|notify me|alert me|create alert|tell me when|let me know)/.test(t)) {
    return { intent: /(alert|notify|tell me|let me know)/.test(t) ? 'create_alert' : 'save_search', confidence: 0.7, entities: {} };
  }
  if (/(cheapest|cheap|affordable|budget[-\s]?friendly|lowest price|low cost|least expensive|bei nafuu|nafuu|gharama ndogo|ebbeeyi entono|ssente ntono|can i get|could i get|do you have).*(area|house|home|room|apartment|flat|property|rent|buy|stay|live|land|plot|student|hostel)?/.test(t)) {
    return { intent: 'property_search', confidence: 0.72, entities: { affordability: true } };
  }
  if (/(filter|bedroom|bedrooms|min price|max price|under|above|house|apartment|studio|hostel|office|shop|warehouse|furnished|bathroom|amenit)/.test(t)) {
    return { intent: 'apply_filters', confidence: 0.66, entities: {} };
  }
  // "ot" (Acholi: house) is two letters: without boundaries it matched inside
  // "kooti" and "simuyote" and turned a Luganda report of land thieves into a
  // property search (3 Nov 2026).
  if (/(find|search|looking|rent|buy|sale|house|apartment|property|student|accommodation|hostel|area|nyumba|shamba|kiwanja|ardhi|plot|ttaka|enju|\bot\b|\bot me\b)/.test(t)) {
    return { intent: 'property_search', confidence: 0.62, entities: {} };
  }
  // "interest" alone matched "interested": "Delete am not interested", from an
  // agent we had just said goodbye to, got the mortgage notice (10 Nov 2026).
  if (/\b(mortgages?|home loans?|loans?|deposits?|repayments?|interest rates?)\b/.test(t)) {
    return { intent: 'mortgage_help', confidence: 0.66, entities: {} };
  }
  if (/(report|fraud|scam|suspicious|fake)/.test(t)) {
    return { intent: 'report_listing', confidence: 0.7, entities: {} };
  }
  return { intent: 'unknown', confidence: 0.2, entities: {} };
}

function shouldUseFastIntentPath({ text = '', step = '', fallback = {} } = {}) {
  const clean = cleanText(text, 700);
  const currentStep = String(step || '').trim().toLowerCase();
  const fallbackIntent = normalizeIntent(fallback.intent);
  const confidence = safeNumber(fallback.confidence, 0);

  if (!clean) return true;
  if (WHATSAPP_INTENT_AI_MODE === 'off' || WHATSAPP_INTENT_AI_MODE === 'fast') return true;
  if (WHATSAPP_INTENT_AI_MODE === 'always') return false;

  // Borrowed from the Claw runtime idea of keeping the hot message loop lean:
  // deterministic flow steps should not wait on a model unless the message is
  // clearly trying to change task.
  const flowOwnedSteps = new Set([
    'listing_type',
    'ownership',
    'title',
    'district',
    'area',
    'price',
    'bedrooms',
    'description',
    'photos',
    'ask_deposit',
    'ask_contract',
    'ask_university',
    'ask_distance',
    'ask_public_name',
    'ask_contact_method',
    'ask_contact_value',
    'ask_id_number',
    'ask_selfie',
    'ask_phone',
    'verify_otp'
  ]);

  if (flowOwnedSteps.has(currentStep) && fallbackIntent === 'unknown') return true;
  if (flowOwnedSteps.has(currentStep) && confidence < 0.7) return true;

  if (['greeting', 'main_menu', 'search_type', 'search_area', 'agent_area'].includes(currentStep)) {
    return confidence >= 0.64 && fallbackIntent !== 'unknown';
  }

  return false;
}

const QUERY_SEARCH_TYPE_RULES = [
  { type: 'land', re: /\b(land|plot|plots|acre|acres|farm|shamba|kiwanja|ardhi|ttaka)\b/i },
  { type: 'student', re: /\b(student|students|hostel|dorm|campus|university)\b/i },
  { type: 'commercial', re: /\b(commercial|office|retail|warehouse|shop|business)\b/i },
  { type: 'rent', re: /\b(rent|rentals?|to rent|lease|monthly|per month|\/month)\b/i },
  { type: 'sale', re: /\b(buy|buying|sale|for sale|purchase|own)\b/i }
];

const QUERY_PROPERTY_TYPE_RULES = [
  { value: 'house', re: /\b(house|home|nyumba|enju)\b/i },
  { value: 'villa', re: /\b(villa)\b/i },
  { value: 'apartment', re: /\b(apartment|flat)\b/i },
  { value: 'townhouse', re: /\b(townhouse)\b/i },
  { value: 'bungalow', re: /\b(bungalow)\b/i },
  { value: 'studio', re: /\b(studio)\b/i },
  { value: 'hostel', re: /\b(hostel|dorm|dormitory)\b/i },
  { value: 'office', re: /\b(office)\b/i },
  { value: 'warehouse', re: /\b(warehouse)\b/i },
  { value: 'retail shop', re: /\b(retail|shop|storefront)\b/i },
  { value: 'land', re: /\b(shamba|kiwanja|ardhi|ttaka)\b/i }
];

const QUERY_WORD_NUMBERS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10
};

const QUERY_NEAR_ME_RULES = [
  /\bnear\s+me\b/i,
  /\baround\s+me\b/i,
  /\bnearby\b/i,
  /\bmy\s+location\b/i,
  /\bclose\s+to\s+me\b/i,
  /\bwithin\s+\d+(?:\.\d+)?\s*(?:km|kms|kilomet(?:er|re)s?|mi|mile|miles)\b/i
];

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function normalizeSearchType(value, fallback = 'any') {
  const raw = String(value || '').trim().toLowerCase();
  if (['sale', 'rent', 'student', 'commercial', 'land', 'any'].includes(raw)) return raw;
  return fallback;
}

function normalizeBudgetPeriod(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (['month', 'week', 'year', 'semester'].includes(raw)) return raw;
  return null;
}

function normalizeBool(value) {
  if (typeof value === 'boolean') return value;
  const raw = String(value || '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(raw)) return true;
  if (['0', 'false', 'no', 'n'].includes(raw)) return false;
  return false;
}

function parseAmountWithSuffix(rawNumber, suffix) {
  let amount = Number(String(rawNumber || '').replace(/[, ]+/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const tail = String(suffix || '').toLowerCase();
  if (tail === 'k' || tail.startsWith('thousand')) amount *= 1_000;
  if (tail === 'm' || tail.startsWith('million')) amount *= 1_000_000;
  if (tail === 'b' || tail === 'bn' || tail.startsWith('billion')) amount *= 1_000_000_000;
  return amount;
}

function parseBedsHeuristic(text) {
  const clean = cleanText(text, 500).toLowerCase();
  let m = clean.match(/\b(\d+)\s*[- ]?(?:bed|beds|bedroom|bedrooms|br)\b/i);
  if (m) return Number(m[1]);
  m = clean.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\s*[- ]?(?:bed|beds|bedroom|bedrooms|br)\b/i);
  if (m) return QUERY_WORD_NUMBERS[m[1]] || 0;
  m = clean.match(/\b(?:bed|beds|bedroom|bedrooms)\s*(\d+)\b/i);
  if (m) return Number(m[1]);
  return 0;
}

function parseSearchTypeHeuristic(text, fallback = 'any') {
  const clean = cleanText(text, 600);
  for (const rule of QUERY_SEARCH_TYPE_RULES) {
    if (rule.re.test(clean)) return rule.type;
  }
  return normalizeSearchType(fallback, 'any');
}

function parseTransactionTypeHeuristic(text, fallbackType = 'any') {
  const clean = cleanText(text, 600).toLowerCase();
  if (/\b(for rent|to rent|to let|for lease|rental)\b/.test(clean)) return 'rent';
  if (/\b(for sale|buy|buying|purchase)\b/.test(clean)) return 'sale';
  const fallback = normalizeSearchType(fallbackType, 'any');
  return ['rent', 'sale'].includes(fallback) ? fallback : null;
}

function parsePropertyTypeHeuristic(text) {
  const clean = cleanText(text, 600);
  for (const rule of QUERY_PROPERTY_TYPE_RULES) {
    if (rule.re.test(clean)) return rule.value;
  }
  return null;
}

function parseAreaHeuristic(text) {
  const clean = cleanText(text, 700);
  if (!clean) return null;
  const lower = clean.toLowerCase();

  // A district named as a word, never inside another ("kumbuulira" is not Lira, 15 Dec 2026).
  const districtHit = DISTRICTS.find((d) => {
    const name = String(d || '').trim().toLowerCase();
    return name && new RegExp(`(?:^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`).test(lower);
  });
  if (districtHit) return districtHit;

  const areaRe = /\b(?:in|at|around|near|within|from)\s+([a-z][a-z\s'-]{2,})/i;
  const m = lower.match(areaRe);
  if (!m || !m[1]) return null;

  const candidate = m[1]
    .split(/\b(for|under|max|with|within|around|budget|monthly|per|a month|near me|my location|phone|call|rent|sale|buy)\b/i)[0]
    .replace(/[^a-z\s'-]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!candidate || candidate === 'uganda') return null;

  return candidate
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function stripLinksAndIdsForNumericParsing(text = '') {
  return cleanText(text, 1200)
    .replace(/\b(?:https?:\/\/)?(?:www\.)?makaug\.com\/property\/[a-f0-9-]{8,}\b/gi, ' ')
    .replace(/\b(?:https?:\/\/)?(?:www\.)?makaug\.com\/[^\s]+/gi, ' ')
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\b[a-f0-9]{8}-[a-f0-9-]{12,}\b/gi, ' ');
}

function parseBudgetHeuristic(text) {
  const raw = stripLinksAndIdsForNumericParsing(text);
  if (!raw) return { maxBudgetUgx: 0, budgetPeriod: null, convertedFromUsd: false };

  const lower = raw.toLowerCase().replace(/us dollars?/g, 'usd');
  const rx = /(?:(usd|\$|ugx|ush|shs)\s*)?(\d[\d,\s]*(?:\.\d+)?)\s*(thousand|thousands|million|millions|billion|billions|bn|k|m|b)?\s*(usd|ugx|ush|shs)?/gi;
  const candidates = [];

  let m;
  while ((m = rx.exec(lower)) !== null) {
    const curA = (m[1] || '').toLowerCase();
    const curB = (m[4] || '').toLowerCase();
    const amount = parseAmountWithSuffix(m[2], m[3]);
    if (!amount) continue;

    const currency = curA || curB || (m[0].includes('$') ? 'usd' : 'ugx');
    const start = Math.max(0, (m.index || 0) - 28);
    const end = Math.min(lower.length, (m.index || 0) + m[0].length + 28);
    const context = lower.slice(start, end);
    const before = lower.slice(Math.max(0, (m.index || 0) - 24), m.index || 0);

    let score = 0;
    if (/\b(for|under|max(?:imum)?|budget(?:\s+of)?|up to|around|about|at)\b/i.test(before)) score += 4;
    if (/\b(per\s*month|a month|monthly|\/month|pm|per\s*week|weekly|\/week|per\s*year|yearly|annually|\/year|semester|\/sem)\b/i.test(context)) score += 2;
    if (curA || curB || m[0].includes('$')) score += 2;
    if (m[3]) score += 1;
    if (amount >= 100_000) score += 1;
    if (amount < 10_000 && !(curA || curB || m[0].includes('$'))) score -= 3;
    if (/\b(bed|beds|bedroom|bedrooms|bath|bathroom|toilet|room)\b/i.test(context)) score -= 6;
    if (/\b(acre|acres|sq\s?m|sqm|sqft|hectare|plot|plots)\b/i.test(context)) score -= 3;

    candidates.push({ amount, currency, score });
  }

  if (!candidates.length) return { maxBudgetUgx: 0, budgetPeriod: null, convertedFromUsd: false };
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best.score < -1) return { maxBudgetUgx: 0, budgetPeriod: null, convertedFromUsd: false };

  // Today's rate from services/fxRateService (falls back to USD_TO_UGX_RATE, then 3800).
  const rate = Number(usdToUgxRate());
  const maxBudgetUgx = best.currency === 'usd' || best.currency === '$'
    ? Math.round(best.amount * (Number.isFinite(rate) && rate > 0 ? rate : 3800))
    : Math.round(best.amount);

  let budgetPeriod = null;
  if (/\b(per\s*month|a month|monthly|\/month|pm)\b/i.test(lower)) budgetPeriod = 'month';
  else if (/\b(per\s*week|weekly|\/week)\b/i.test(lower)) budgetPeriod = 'week';
  else if (/\b(per\s*year|yearly|annually|\/year)\b/i.test(lower)) budgetPeriod = 'year';
  else if (/\b(semester|\/sem|per\s*semester)\b/i.test(lower)) budgetPeriod = 'semester';

  return {
    maxBudgetUgx,
    budgetPeriod,
    convertedFromUsd: best.currency === 'usd' || best.currency === '$'
  };
}

function isNearMeHeuristic(text) {
  const clean = cleanText(text, 600);
  if (!clean) return false;
  return QUERY_NEAR_ME_RULES.some((rule) => rule.test(clean));
}

function normalizeNaturalQueryPayload(payload = {}, fallbackType = 'any') {
  const searchType = normalizeSearchType(payload.searchType || payload.search_type, fallbackType);
  const areaRaw = cleanText(payload.area || payload.location || payload.area_name || payload.district || '', 120);
  const districtRaw = cleanText(payload.district || '', 120);
  const area = areaRaw || null;
  const district = districtRaw || null;
  const bedsMin = Math.max(0, parseInt(payload.bedsMin ?? payload.bedrooms ?? payload.beds ?? 0, 10) || 0);
  const propertyType = cleanText(payload.propertyType || payload.property_type || '', 60) || null;
  const rawTransactionType = cleanText(payload.transactionType || payload.transaction_type || '', 20).toLowerCase();
  const transactionType = ['rent', 'sale'].includes(rawTransactionType) ? rawTransactionType : null;
  const maxBudgetUgx = Math.max(0, Math.round(Number(payload.maxBudgetUgx ?? payload.budget ?? payload.budget_max ?? 0) || 0));
  const budgetPeriod = normalizeBudgetPeriod(payload.budgetPeriod || payload.period);
  const useSharedLocation = normalizeBool(payload.useSharedLocation ?? payload.use_shared_location ?? payload.near_me);
  const confidence = clamp(payload.confidence ?? 0.72, 0, 1);

  const hasSignal = Boolean(
    area
    || district
    || bedsMin > 0
    || propertyType
    || transactionType
    || maxBudgetUgx > 0
    || useSharedLocation
    || (searchType && searchType !== 'any')
  );

  return {
    hasSignal,
    searchType,
    area,
    district,
    bedsMin,
    propertyType,
    transactionType,
    maxBudgetUgx,
    budgetPeriod,
    useSharedLocation,
    convertedFromUsd: Boolean(payload.convertedFromUsd || payload.converted_from_usd),
    confidence,
    raw: payload
  };
}

function mergeNaturalQueryPayloads(primary = {}, secondary = {}, fallbackType = 'any') {
  const p = primary && typeof primary === 'object' ? primary : {};
  const s = secondary && typeof secondary === 'object' ? secondary : {};

  const merged = normalizeNaturalQueryPayload(
    {
      searchType: (p.searchType && p.searchType !== 'any') ? p.searchType : (s.searchType || fallbackType),
      area: p.area || s.area || '',
      district: p.district || s.district || '',
      bedsMin: Number(p.bedsMin || 0) > 0 ? p.bedsMin : (s.bedsMin || 0),
      propertyType: p.propertyType || s.propertyType || '',
      transactionType: p.transactionType || s.transactionType || '',
      maxBudgetUgx: Number(p.maxBudgetUgx || 0) > 0 ? p.maxBudgetUgx : (s.maxBudgetUgx || 0),
      budgetPeriod: p.budgetPeriod || s.budgetPeriod || null,
      convertedFromUsd: Boolean(p.convertedFromUsd || s.convertedFromUsd),
      useSharedLocation: Boolean(p.useSharedLocation || s.useSharedLocation),
      confidence: clamp(Math.max(Number(p.confidence || 0), Number(s.confidence || 0)), 0, 1)
    },
    fallbackType
  );

  merged.raw = {
    primary: p.raw || p,
    fallback: s.raw || s
  };

  return merged;
}


// --- Make everyday and local-language searches readable by the rules below ---
// Luganda, Kiswahili, Runyankole/Rukiga, Acholi, Lusoga, Arabic, Amharic and
// French property words, common misspellings, and Ugandan shorthand are mapped
// to plain English before parsing. Place names are left as they are.
const MULTILINGUAL_SEARCH_REPLACEMENTS = [
  // shorthand and misspellings
  [/\b(\d+)\s*(?:bdrm|bdrms|bdr|bd|bedrm|bedrms|brm)s?\b/gi, '$1 bedroom'],
  [/\b(?:hosue|hosuee|hous|huose|hse|hous3)\b/gi, 'house'],
  [/\b(?:rnt|rnet|retn|rentt)\b/gi, 'rent'],
  [/\b4\s+sale\b/gi, 'for sale'],
  [/\b(?:apartmnt|apartmnet|aprtment|appartment|apartmen|apt)\b/gi, 'apartment'],
  [/\b(?:laand|lnd|lands)\b/gi, 'land'],
  [/\b(?:plott|plto)\b/gi, 'plot'],
  [/\b(?:comercial|commerical)\b/gi, 'commercial'],
  [/\b(?:hostle|hostal)\b/gi, 'hostel'],
  // Luganda / Lusoga / Runyankole / Rukiga
  [/\b(?:ey'?okupangisa|y'?okupangisa|okupangisa|okupangisibwa|okukodisa|y'?okukodisa|ey'?okukodisa|okukodisha|okukodesa|y'?okukodesa|ey'?okukodesa|kukodesa|kukodisa|kupangisa|pangisa)\b/gi, 'for rent'],
  [/\b(?:okugula|okuguula|okugura|kugula|kugura|okugulibwa|okutunda|ey'?okutunda)\b/gi, 'to buy'],
  [/\b(?:ennyumba|enyumba|ennyumba|amayumba|enju|inzu|ennju|enn?humba|amanhumba)\b/gi, 'house'],
  // "ebisenge bibiri" is two rooms; "omuzigo" is the one or two rooms people rent.
  [/\b(?:ebisenge|ebishenge)\s+(?:bi)?biri\b/gi, '2 bedroom'],
  [/\b(?:ebisenge|ebishenge)\s+(?:bi)?s(?:s)?atu\b/gi, '3 bedroom'],
  [/\b(?:ebisenge|ebishenge)\s+bina\b/gi, '4 bedroom'],
  [/\b(?:ebisenge|ebishenge)\s+bitaano\b/gi, '5 bedroom'],
  [/\b(?:omuzigo|emizigo|muzigo|mizigo)\b(?!\s+(?:for\s+)?rent)/gi, 'room for rent'],
  [/\b(?:ekisenge|ebisenge|akasenge|ekishenge|ebishenge)\b/gi, 'room'],
  [/\b(?:ttaka|itaka|ettaka|eitaka|ekibanja|ekyalo)\b/gi, 'land'],
  // "omuri Rubaga" is "in Rubaga" in Runyankole and Rukiga.
  [/\bomuri\s+/gi, 'in '],
  [/\bbedroom\s+(?:emu)\b/gi, '1 bedroom'],
  [/\b(?:bedroom|bedrooms|ebisenge)\s+(?:bbiri|ibiri)\b/gi, '2 bedroom'],
  [/\b(?:bedroom|bedrooms|ebisenge)\s+(?:ssatu|isatu)\b/gi, '3 bedroom'],
  [/\b(?:bedroom|bedrooms|ebisenge)\s+(?:nnya|ina)\b/gi, '4 bedroom'],
  [/\b(?:bedroom|bedrooms|ebisenge)\s+(?:ttaano|itaano)\b/gi, '5 bedroom'],
  // Kiswahili
  // "Nyumba ya kupanga" is a home to rent: it was asked "to rent or to buy?" (1 Jan 2027).
  [/\b(?:(?:ya|za|cha|vya|la|wa)\s+)?kupanga(?:sha)?\b|\b(?:(?:ya|za|cha|vya)\s+)?kukodi(?:sha)?\b|\bupangaji\b/gi, 'for rent'],
  [/\b(?:kununua|kuuza|ya\s+kuuza)\b/gi, 'to buy'],
  [/\bnyumba\b/gi, 'house'],
  [/\b(?:chumba|vyumba\s+vya\s+kulala)\b/gi, 'room'],
  [/\bvyumba\s+(\d+)\b/gi, '$1 bedroom'],
  [/\bvyumba\s+(?:viwili|mbili)\b/gi, '2 bedroom'],
  [/\bvyumba\s+(?:vitatu|tatu)\b/gi, '3 bedroom'],
  [/\bvyumba\s+(?:vinne|nne)\b/gi, '4 bedroom'],
  [/\b(?:shamba|kiwanja|ardhi)\b/gi, 'land'],
  [/\bduka\b/gi, 'shop'],
  [/\bofisi\b/gi, 'office'],
  // Acholi
  [/\b(?:ot|odi)\s+(?=me\s+(?:apanga|awila|wilo|acata|cat|rent|sale)\b)/gi, 'house '],
  [/\b(ayenyo|yenyo|amito)\s+(?:ot|odi)\b/gi, '$1 house'],
  [/\bme\s+(?:rent|apanga)\b|\bapanga\b/gi, 'for rent'],
  [/\bme\s+(?:awila|wilo|acata|cat)\b|\b(?:awila|wilo)\b/gi, 'for sale'],
  [/\b(?:ngom)\b/gi, 'land'],
  // French
  [/(^|\s)(?:à|a)\s+louer\b|\ben\s+location\b/gi, '$1for rent'],
  [/(^|\s)(?:à|a)\s+vendre\b/gi, '$1for sale'],
  [/(^|\s)à\s+(?=[A-Z])/g, '$1in '],
  [/\bmaison\b/gi, 'house'],
  [/\bappartement\b/gi, 'apartment'],
  [/\bterrain\b/gi, 'land'],
  [/\bchambres?\b/gi, 'bedroom'],
  // Arabic
  [/للإيجار|للايجار|إيجار|ايجار|للاستئجار|لاستئجار|استئجار|أستأجر/g, ' for rent '],
  [/للبيع|شراء|أشتري|اشتري/g, ' for sale '],
  [/(\d+)\s*غرف(?:\s*نوم)?/g, ' $1 bedroom '],
  [/غرفتين|غرفتي\s*نوم|بغرفتين/g, ' 2 bedroom '],
  [/شقة|شقه/g, ' apartment '],
  [/منزل|بيت|فيلا/g, ' house '],
  [/أرض|ارض/g, ' land '],
  [/مكتب/g, ' office '],
  [/ في /g, ' in '],
  [/كمبالا/g, ' Kampala '], [/كولولو/g, ' Kololo '], [/روباغا|روباجا/g, ' Rubaga '], [/كابالاغالا|كابالاجالا/g, ' Kabalagala '], [/واكيسو/g, ' Wakiso '], [/عنتيبي/g, ' Entebbe '],
  [/جينجا/g, ' Jinja '], [/موكونو/g, ' Mukono '], [/نتيندا/g, ' Ntinda '], [/موينغا|مويينغا/g, ' Muyenga '],
  [/ناكاسيرو/g, ' Nakasero '], [/بوغولوبي/g, ' Bugolobi '], [/كيرا/g, ' Kira '], [/مولاغو|مولاجو/g, ' Mulago '],
  // Amharic
  [/የሚከራይ|የሚከራዩ|ለመከራየት|መከራየት|ለኪራይ|ኪራይ/g, ' for rent '],
  [/የሚሸጥ|የሚሸጡ|ለመግዛት|መግዛት|ለሽያጭ|ሽያጭ/g, ' for sale '],
  [/(\d+)\s*መኝታ(?:\s*ቤት|\s*ክፍል)?/g, ' $1 bedroom '],
  [/አፓርትመንት/g, ' apartment '],
  [/ቤት/g, ' house '],
  [/መሬት/g, ' land '],
  [/ቢሮ/g, ' office '],
  [/ካምፓላ/g, ' Kampala '], [/ኮሎሎ/g, ' Kololo '], [/ሩባጋ/g, ' Rubaga '], [/ንቲንዳ/g, ' Ntinda '], [/ካባላጋላ/g, ' Kabalagala '], [/ኢንቴቤ|እንቴቤ/g, ' Entebbe '], [/ዋኪሶ/g, ' Wakiso '], [/ጂንጃ/g, ' Jinja ']
];

// "e Ntinda", "omu Mbarara", "mu Kampala", "i Gulu" → "in Ntinda" (only before a capitalised or known word).
// "i Mbarara" is a locative, as "e Ntinda" is. "which places can i get at
// that amount" is English (23 Nov 2026): its "i" was read as "in", and a renter
// was asked twice where "Get At" is. So "i" counts only before a place we know.
function isKnownPlaceWord(word = '') {
  try {
    return require('../utils/ugandaLocationRegistry').resolveCanonicalUgandaLocation(word).status === 'matched';
  } catch (_error) {
    return false;
  }
}

function normalizeLocativePrefixes(text = '') {
  return String(text || '')
    .replace(/(^|\s)(?:e|omu|mu|ku|kuri)\s+(?=[A-Za-z][a-z]{2,})/g, '$1in ')
    .replace(/(^|\s)i\s+(?=([A-Za-z][a-z]{2,}))/g, (all, lead, word) => (isKnownPlaceWord(word) ? `${lead}in ` : all))
    .replace(/\b(?:okumpi\s+n[e']|karibu\s+na)\s+/gi, 'near ');
}

function normalizeMultilingualSearchText(text = '') {
  let out = String(text || '');
  for (const [re, replacement] of MULTILINGUAL_SEARCH_REPLACEMENTS) out = out.replace(re, replacement);
  out = normalizeLocativePrefixes(out);
  return out.replace(/\s+/g, ' ').trim();
}

// Plot sizes ("50x100", "50 by 100 ft") and distances ("10 miles", "5 km") are not budgets.
function stripNonBudgetNumbers(text = '') {
  return String(text || '')
    .replace(/\b\d+(?:\.\d+)?\s*(?:x|by|\*)\s*\d+(?:\.\d+)?\s*(?:ft|feet|fts|m|metres|meters)?\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:km|kms|kilomet(?:er|re)s?|k\.m\.?|mi|mile|miles|minutes?|mins?)\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:acres?|decimals?|hectares?|ha|sq\.?\s?m|sqm|sqft|square\s+(?:metres?|meters?|feet))\b/gi, ' ');
}

function heuristicNaturalPropertyQuery({ text = '', fallbackType = 'any' } = {}) {
  const original = cleanText(text, 1200);
  const clean = normalizeMultilingualSearchText(original);
  const budget = parseBudgetHeuristic(stripNonBudgetNumbers(clean));
  let proximity = null;
  try {
    proximity = require('./landmarkService').parseProximityQuery(clean);
  } catch (_error) {
    proximity = null;
  }
  // "near Mulago hospital": the landmark is not an area to filter by text.
  let area = parseAreaHeuristic(proximity ? clean.replace(/\b(?:near(?:by)?|close to|next to|around|within|from|walking distance (?:to|from)|not far from)\b.*$/i, '') : clean);
  if (proximity?.area) area = proximity.area.replace(/\b\w/g, (c) => c.toUpperCase());
  const payload = normalizeNaturalQueryPayload(
    {
      searchType: parseSearchTypeHeuristic(clean, fallbackType),
      area,
      bedsMin: parseBedsHeuristic(clean),
      propertyType: parsePropertyTypeHeuristic(clean),
      transactionType: parseTransactionTypeHeuristic(clean, fallbackType),
      maxBudgetUgx: budget.maxBudgetUgx,
      budgetPeriod: budget.budgetPeriod,
      convertedFromUsd: budget.convertedFromUsd,
      useSharedLocation: isNearMeHeuristic(clean) && !proximity,
      confidence: 0.65
    },
    fallbackType
  );
  if (proximity) {
    payload.proximity = proximity;
    payload.hasSignal = true;
  }
  if (clean !== original) payload.normalizedText = clean;
  return payload;
}

async function detectWhatsappLanguage({ text = '', sessionLanguage = 'en', step = '', providerScope = '' } = {}) {
  const clean = cleanText(text, 1200);
  const fallback = {
    language: normalizeLanguageCode(sessionLanguage),
    confidence: 0.5,
    explicitSwitch: false,
    reason: 'session_fallback',
    model: 'heuristic'
  };

  if (!clean) return fallback;

  const client = getClient(providerScope);
  if (!client) return fallback;

  const model = getTaskModel('language', process.env.OPENAI_LANGUAGE_MODEL || process.env.OPENAI_INTENT_MODEL || 'gpt-4.1-mini', providerScope);

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You detect the user's language for makaug WhatsApp.
Supported languages: ${JSON.stringify(SUPPORTED_AI_LANGUAGES)}.
Return strict JSON only:
{
  "language": "en|lg|sw|ac|ny|rn|sm|am|ar",
  "confidence": number 0..1,
  "explicitSwitch": boolean,
  "reason": "short explanation"
}
Rules:
- Detect the language the user is actually using, not the country, district, or property location.
- If the user says "respond in English/Luganda/Kiswahili/Amharic/Arabic/etc", set explicitSwitch true and use that requested language.
- If text mixes languages, choose the language of the user's request.
- Never treat a language name as a property search area.
- Rukiga and Runyankole are Ugandan languages. Do not map them to Kinyarwanda.
- Do not use Kinyarwanda as a fallback language; use English fallback if uncertain.
- If uncertain, keep the current session language with lower confidence.`
        },
        {
          role: 'user',
          content: JSON.stringify({
            text: clean,
            currentSessionLanguage: normalizeLanguageCode(sessionLanguage),
            step
          })
        }
      ]
    }, { preferJson: true });

    const raw = completion?.choices?.[0]?.message?.content || '{}';
    const parsed = safeJsonParse(raw, {});
    const language = normalizeLanguageCode(parsed.language || fallback.language);
    const confidence = clamp(parsed.confidence || 0, 0, 1) || fallback.confidence;
    const output = {
      language,
      confidence,
      explicitSwitch: Boolean(parsed.explicitSwitch),
      reason: cleanText(parsed.reason || 'ai_detected', 300),
      model
    };

    await logAiModelEvent({
      eventType: 'language_detection',
      source: 'whatsapp',
      inputPayload: { text: clean, sessionLanguage: normalizeLanguageCode(sessionLanguage), step },
      outputPayload: output,
      modelName: model,
      language,
      qualityScore: output.confidence
    });

    return output;
  } catch (error) {
    logger.warn('AI language detection failed, using session language.', error.message);
    await logAiModelEvent({
      eventType: 'language_detection_error',
      source: 'whatsapp',
      inputPayload: { text: clean, sessionLanguage: normalizeLanguageCode(sessionLanguage), step },
      outputPayload: fallback,
      modelName: model,
      language: fallback.language,
      qualityScore: fallback.confidence,
      errorMessage: error.message
    });
    return fallback;
  }
}

async function extractNaturalPropertyQuery({ text = '', language = 'en', sessionData = {}, fallbackType = 'any', providerScope = '' } = {}) {
  const fallback = heuristicNaturalPropertyQuery({ text, fallbackType });
  const client = getClient(providerScope);
  const languageCode = normalizeLanguageCode(language);
  if (!client) {
    return {
      ...fallback,
      model: 'heuristic'
    };
  }

  const model = getTaskModel(
    'extract',
    process.env.OPENAI_EXTRACT_MODEL || process.env.OPENAI_INTENT_MODEL || 'gpt-4.1-mini',
    providerScope
  );

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `Extract structured real-estate search filters for makaug WhatsApp assistant.
Return strict JSON only:
{
  "searchType": "sale|rent|student|commercial|land|any",
  "area": "string or empty",
  "district": "string or empty",
  "bedsMin": number,
  "propertyType": "string or empty",
  "transactionType": "rent|sale|null",
  "maxBudgetUgx": number,
  "budgetPeriod": "month|week|year|semester|null",
  "convertedFromUsd": boolean,
  "useSharedLocation": boolean,
  "confidence": number 0..1
}
Rules:
- Detect natural queries like "2 bed in Muyenga under $20k per month".
- For commercial and land searches, preserve the independent transaction axis in transactionType.
- Detect Uganda language queries such as "Natafuta shamba Mbale", "Noonya enju eya rent e Kampala", and "Funa agent e Wakiso".
- Convert USD to UGX using rate 1 USD = ${Math.round(usdToUgxRate())}.
- Treat Kampala, Wakiso, Mukono, Mbale, Jinja, Mbarara, Gulu, etc. as places, never as property types.
- Treat English/Luganda/Kiswahili/Acholi/Runyankole/Rukiga/Lusoga/Amharic/Arabic as languages, never as search areas.
- Never invent impossible numbers.
- If uncertain, set low confidence and leave field empty rather than hallucinating.`
        },
        {
          role: 'user',
          content: JSON.stringify({
            text: cleanText(text, 1200),
            language: languageCode,
            sessionData,
            fallbackType: normalizeSearchType(fallbackType, 'any')
          })
        }
      ]
    }, { preferJson: true });

    const raw = completion?.choices?.[0]?.message?.content || '{}';
    const parsed = safeJsonParse(raw, {});
    const normalized = mergeNaturalQueryPayloads(
      normalizeNaturalQueryPayload(parsed, fallbackType),
      fallback,
      fallbackType
    );

    await logAiModelEvent({
      eventType: 'natural_query_extraction',
      source: 'whatsapp',
      inputPayload: { text: cleanText(text, 1200), language: languageCode, fallbackType },
      outputPayload: normalized,
      modelName: model,
      language: languageCode,
      qualityScore: normalized.confidence
    });

    return {
      ...normalized,
      model
    };
  } catch (error) {
    logger.warn('Natural query extraction failed, using heuristics.', error.message);
    await logAiModelEvent({
      eventType: 'natural_query_extraction_error',
      source: 'whatsapp',
      inputPayload: { text: cleanText(text, 1200), language: languageCode, fallbackType },
      outputPayload: fallback,
      modelName: model,
      language: languageCode,
      qualityScore: fallback.confidence,
      errorMessage: error.message
    });
    return {
      ...fallback,
      model: 'heuristic_fallback'
    };
  }
}

async function classifyWhatsappIntent({ text, language = 'en', step = '', sessionData = {}, providerScope = '' }) {
  const fallback = heuristicIntent(text);
  if (shouldUseFastIntentPath({ text, step, fallback })) {
    return {
      ...fallback,
      model: 'heuristic_fast'
    };
  }

  const client = getClient(providerScope);
  if (!client) {
    return {
      ...fallback,
      model: 'heuristic'
    };
  }

  let model = getTaskModel('intent', process.env.OPENAI_INTENT_MODEL || 'gpt-4.1-mini', providerScope);

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You classify intents for makaug.com WhatsApp assistant for Uganda.
Return strict JSON only:
{
  "intent": one of ${JSON.stringify(INTENTS)},
  "confidence": number between 0 and 1,
  "entities": object with optional keys:
    - listing_type: sale | rent | student | commercial | land | any
    - area: string
    - district: string
    - budget: number
    - budget_max: number
    - period: month | week | year | semester
    - bedrooms: number
    - property_type: house | villa | apartment | townhouse | bungalow | studio | office | warehouse | retail shop | hostel
    - language: en | lg | sw | ac | ny | rn | sm | am | ar
}
Rules:
- Off-plan search covers users looking for off-plan homes, new developments, launch projects or projects under construction. Off-plan listing must win when a developer, investor or agent wants to list, register, add, advertise or promote an off-plan/new-development project.
- Property search includes natural requests in any supported language, e.g. "2 bed in Kampala", "Natafuta shamba Mbale", "Noonya enju eya rent".
- Property search also includes conversational affordability questions such as "what is the cheapest area to stay in?", "what is the cheapest area?", "can I get a house for $2 million?", "houses for 2 million", and equivalents in supported languages.
- Property listing must win when the user says they want to list, post, upload, submit, add, create, advertise, or sell their own property/listing, including natural seller messages like "I want to sale my house in Rubaga", "am selling my land with a land title" or "hello am selling the land on Entebbe main road", even when the same message says "for sale" or "to rent". Treat common grammar and spelling variants such as "want to sale my house" as seller intent, not buyer search.
- search_near_me means the user wants the compact website Location control or WhatsApp shared location search. shared_location_search means a WhatsApp latitude/longitude was provided. Default radius is 10 miles / 16.1 km.
- apply_filters means the user is refining by property type, min price, max price, bedrooms, bathrooms, amenities, campus, title type, or commercial type.
- Do not present makaug as an official title-checking, legal-clearance, or government records service. The assistant should mirror the website: search/list properties, contact sellers/brokers, use safety guidance, and recommend independent professional review before payment.
- save_search and create_alert store location/radius when available. property_need_request is for no-results demand capture.
- Agent search includes "find me an agent/broker" and equivalents in supported languages.
- Language change requests like "respond in Luganda" should set entities.language and intent unknown unless another action is also requested.
- Never treat language names as districts or areas.
- If the user is mid-flow, use step/sessionData to preserve the flow unless the new message clearly starts a different action.`
        },
        {
          role: 'user',
          content: JSON.stringify({
            language: normalizeLanguageCode(language),
            step,
            text,
            sessionData
          })
        }
      ]
    }, { preferJson: true });

    const raw = completion?.choices?.[0]?.message?.content || '{}';
    const parsed = safeJsonParse(raw, {});
    const aiIntent = normalizeIntent(parsed.intent);
    const aiConfidence = clamp(parsed.confidence || 0, 0, 1);
    const aiEntities = parsed.entities && typeof parsed.entities === 'object' ? parsed.entities : {};
    const fallbackIntent = normalizeIntent(fallback.intent);
    const fallbackConfidence = clamp(fallback.confidence || 0, 0, 1);

    const shouldUseFallbackIntent = aiIntent === 'unknown' || aiConfidence < 0.45;
    const intent = shouldUseFallbackIntent ? fallbackIntent : aiIntent;
    const confidence = shouldUseFallbackIntent
      ? Math.max(fallbackConfidence, aiConfidence)
      : aiConfidence;
    const entities = {
      ...(fallback.entities || {}),
      ...aiEntities
    };

    return {
      intent,
      confidence,
      entities,
      model
    };
  } catch (error) {
    logger.warn('AI intent classification failed, falling back to heuristics.', error.message);
    await logAiModelEvent({
      eventType: 'intent_classification_error',
      source: 'whatsapp',
      inputPayload: { language, step, text },
      outputPayload: { fallback },
      modelName: model,
      language: normalizeLanguageCode(language),
      errorMessage: error.message
    });
    return {
      ...fallback,
      model: 'heuristic_fallback'
    };
  }
}

function audioExtensionFromType(mediaType = '') {
  const type = String(mediaType || '').toLowerCase();
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  if (type.includes('wav')) return 'wav';
  if (type.includes('webm')) return 'webm';
  if (type.includes('mp4') || type.includes('m4a')) return 'm4a';
  return 'ogg';
}

async function transcribeAudioBuffer(buffer, mediaType = 'audio/ogg', sourceMeta = {}) {
  if (!buffer?.length) return null;
  const providerScope = String(sourceMeta.providerScope || '');
  const client = getClient(providerScope);
  if (!client) return null;

  let model = getTaskModel('transcribe', process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe', providerScope);

  try {
    const ext = audioExtensionFromType(mediaType);
    const fileName = `voice-note.${ext}`;
    const file = await toProviderFile(buffer, fileName, { type: mediaType || 'audio/ogg' });

    const tx = await client.audio.transcriptions.create({
      model,
      file
    });

    const text = String(tx?.text || '').trim();
    if (!text) return null;

    const result = {
      text,
      language: String(tx?.language || '').trim().toLowerCase() || null,
      model
    };

    await logAiModelEvent({
      eventType: 'audio_transcription',
      source: 'whatsapp',
      inputPayload: { mediaType, ...sourceMeta },
      outputPayload: { text_length: text.length },
      modelName: model,
      language: result.language
    });

    return result;
  } catch (error) {
    logger.warn('Audio transcription failed:', error.message);
    await logAiModelEvent({
      eventType: 'audio_transcription_error',
      source: 'whatsapp',
      inputPayload: { mediaType, ...sourceMeta },
      outputPayload: {},
      modelName: model,
      errorMessage: error.message
    });
    return null;
  }
}

async function transcribeAudioFromDataUrl(dataUrl, mediaType = 'audio/ogg', options = {}) {
  const raw = String(dataUrl || '');
  const match = raw.match(/^data:([^;,]+)?(?:;[^,]*)?;base64,([a-z0-9+/=\s]+)$/i);
  if (!match) return null;

  const detectedType = match[1] || mediaType || 'audio/ogg';
  const base64 = match[2].replace(/\s+/g, '');
  const maxBytes = Math.max(256_000, Number(process.env.WHATSAPP_VOICE_MAX_BYTES || 8_000_000));
  const approxBytes = Math.floor((base64.length * 3) / 4);
  if (approxBytes > maxBytes) {
    logger.warn(`WhatsApp audio transcription skipped: ${approxBytes} bytes exceeds limit ${maxBytes}.`);
    return null;
  }

  const buffer = Buffer.from(base64, 'base64');
  return transcribeAudioBuffer(buffer, detectedType, {
    source: 'web_bridge_data_url',
    bytes: buffer.length,
    providerScope: options.providerScope || ''
  });
}

/**
 * Read a payment screenshot (MoMo / Airtel SMS or app, bank slip) for the
 * transaction ID and amount. The first of three checks: what it says is only
 * a claim until the wallet's own SMS and a person agree.
 */
async function readPaymentReceipt({ imageDataUrl = '', providerScope = '' } = {}) {
  const rawImage = String(imageDataUrl || '').trim();
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(rawImage)) return { available: false, reason: 'image_missing' };
  if (Math.floor((rawImage.length * 3) / 4) > 4_000_000) return { available: false, reason: 'image_too_large' };
  const client = getClient(providerScope);
  if (!client) return { available: false, reason: 'vision_provider_unavailable' };
  const model = getTaskModel('whatsapp_photo', process.env.OPENAI_WHATSAPP_PHOTO_MODEL || 'gpt-4.1-mini', providerScope);
  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'You read payment receipts from Uganda (MTN Mobile Money, Airtel Money, bank deposit slips and transfer confirmations). Return JSON only: is_payment_receipt (boolean), provider (mtn_momo|airtel_money|bank|other|unknown), transaction_id (string, exactly as printed, empty if none), amount (number, no commas, 0 if unclear), currency (UGX|USD|other), payer (string), recipient (string), date (YYYY-MM-DD or empty), confidence (0..1). Never guess a transaction ID: copy it character by character or leave it empty.'
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Read this payment receipt.' },
            { type: 'image_url', image_url: { url: rawImage, detail: 'high' } }
          ]
        }
      ]
    }, { preferJson: true });
    const parsed = safeJsonParse(completion?.choices?.[0]?.message?.content || '{}', {});
    const result = {
      available: true,
      is_payment_receipt: parsed.is_payment_receipt === true,
      provider: cleanText(parsed.provider, 20).toLowerCase() || 'unknown',
      transaction_id: cleanText(parsed.transaction_id, 60).replace(/\s+/g, ''),
      amount: Math.max(0, Number(parsed.amount) || 0),
      currency: cleanText(parsed.currency, 5).toUpperCase() || 'UGX',
      payer: cleanText(parsed.payer, 80),
      recipient: cleanText(parsed.recipient, 80),
      date: cleanText(parsed.date, 10),
      confidence: clamp(parsed.confidence || 0, 0, 1),
      model
    };
    await logAiModelEvent({
      eventType: 'payment_receipt_reading',
      source: 'whatsapp',
      inputPayload: {},
      outputPayload: { ...result, payer: undefined },
      modelName: model,
      qualityScore: result.confidence
    });
    return result;
  } catch (error) {
    logger.warn('Payment receipt reading failed:', error.message);
    return { available: false, reason: 'vision_error' };
  }
}

// How the picture check words a 3D picture when it gives no yes or no for it.
const RENDER_WORDS = /\b(?:3-?d\b[^.]{0,40}\b(?:render\w*|model|visuali[sz]ation|image|picture)|(?:architectural|digital|computer)[\s-]+(?:\w+[\s-]+)?render\w*|render(?:ing|ed)\b|architectural\s+visuali[sz]ation|artist'?s\s+impression|computer[\s-]+generated)/i;

async function classifyWhatsappListingPhoto({ imageDataUrl = '', expectedSlot = '', providerScope = '' } = {}) {
  const rawImage = String(imageDataUrl || '').trim();
  const safeSlot = cleanText(expectedSlot, 80) || 'property photo';
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(rawImage)) {
    return {
      accepted: false,
      verdict: 'unavailable',
      scene_type: 'unknown',
      matches_expected_slot: false,
      confidence: 0,
      reason: 'image_preview_missing'
    };
  }

  const approxBytes = Math.floor((rawImage.length * 3) / 4);
  if (approxBytes > 3_000_000) {
    return {
      accepted: false,
      verdict: 'unavailable',
      scene_type: 'unknown',
      matches_expected_slot: false,
      confidence: 0,
      reason: 'image_preview_too_large'
    };
  }

  const client = getClient(providerScope);
  if (!client) {
    return {
      accepted: false,
      verdict: 'unavailable',
      scene_type: 'unknown',
      matches_expected_slot: false,
      confidence: 0,
      reason: 'vision_provider_unavailable'
    };
  }

  const model = getTaskModel('whatsapp_photo', process.env.OPENAI_WHATSAPP_PHOTO_MODEL || 'gpt-4.1-mini', providerScope);
  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: `You validate photos for a Uganda property listing form. Return JSON only with: is_property_photo (boolean), is_screenshot_or_document (boolean), scene_type (exterior|living_room|bedroom|kitchen|bathroom|other_property|non_property), matches_expected_slot (boolean), confidence (0..1), reason (short string), overlay_text (short string: any large text stamped or written over the image, such as SOLD, RENTED, FOR SALE, a price; empty if none), sold_stamp (boolean: the image carries a SOLD / RENTED / TAKEN / LET stamp or banner), is_floor_plan (boolean: the image is a floor plan, layout drawing or architectural plan of a home or building; it is a drawing, not a property photo), is_render (boolean: a computer-made or artist's picture of how a building or a site looks or will look: a 3D render, an architectural visualisation; not a floor plan and not a photo), is_vehicle (boolean: the main subject is a vehicle for sale or on show: a car, pickup, truck, bus, motorbike, tractor, aircraft or helicopter, or a boat; a car parked in front of a house that is the subject is not). Reject screenshots, documents, app screens, chats, email screens, memes, people-only photos, products, food, and unrelated images. A real building exterior or interior is a property photo, and so is bare land: a plot, garden, field, boundary markers or the access road. matches_expected_slot is only a hint — any real photo of the property counts. Be conservative about screenshots and unrelated images.`
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Expected photo: ${safeSlot}. Decide whether this is a real property photo and whether it matches that requested scene.`
            },
            {
              type: 'image_url',
              image_url: { url: rawImage, detail: 'low' }
            }
          ]
        }
      ]
    }, { preferJson: true });

    const parsed = safeJsonParse(completion?.choices?.[0]?.message?.content || '{}', {});
    const confidence = clamp(parsed.confidence || 0, 0, 1);
    const isPropertyPhoto = parsed.is_property_photo === true;
    const isScreenshot = parsed.is_screenshot_or_document === true;
    const matchesExpectedSlot = parsed.matches_expected_slot !== false;
    // An architect's 3D picture of the place (1 Jan 2027): "A nature, tourist
    // hotel for sale in Nkoowe", with 10 unfinished cottages, came with one.
    // It was turned away as "not a real photo", and he was told we keep "the
    // photo of a document (a title, say)" private. It goes to review as what it is.
    const isRender = !isScreenshot && parsed.is_floor_plan !== true
      && (parsed.is_render === true || (!isPropertyPhoto && RENDER_WORDS.test(cleanText(parsed.reason, 160))));
    // A car, a motorbike, an aircraft or a boat is never a property photo
    // (23 Dec 2026: an agent's car photos were kept as if they were titles).
    const isVehicle = parsed.is_vehicle === true;
    // The requested view is a suggestion: any real photo of the property counts.
    const accepted = (isPropertyPhoto || isRender) && !isScreenshot && !isVehicle && confidence >= 0.62;
    const result = {
      accepted,
      render: isRender,
      verdict: accepted ? 'accepted' : (isVehicle ? 'vehicle' : (isScreenshot ? 'screenshot_or_document' : (isPropertyPhoto ? 'wrong_property_scene' : 'non_property'))),
      vehicle: isVehicle,
      scene_type: cleanText(parsed.scene_type, 40).toLowerCase() || 'unknown',
      matches_expected_slot: matchesExpectedSlot,
      confidence,
      reason: cleanText(parsed.reason, 160) || (accepted ? 'property_photo' : 'photo_not_accepted'),
      overlay_text: cleanText(parsed.overlay_text, 120),
      sold_stamp: parsed.sold_stamp === true || /\b(sold|sold out|rented out)\b/i.test(cleanText(parsed.overlay_text, 120)),
      // An off-plan project's plans are what its walkthrough is made from (27 Nov 2026).
      floor_plan: parsed.is_floor_plan === true,
      model
    };

    await logAiModelEvent({
      eventType: 'whatsapp_listing_photo_validation',
      source: 'whatsapp',
      inputPayload: { expected_slot: safeSlot, image_bytes_approx: approxBytes },
      outputPayload: result,
      modelName: model,
      qualityScore: confidence
    });
    return result;
  } catch (error) {
    logger.warn('WhatsApp listing photo validation failed:', error.message);
    await logAiModelEvent({
      eventType: 'whatsapp_listing_photo_validation_error',
      source: 'whatsapp',
      inputPayload: { expected_slot: safeSlot, image_bytes_approx: approxBytes },
      outputPayload: { accepted: false },
      modelName: model,
      errorMessage: error.message
    });
    return {
      accepted: false,
      verdict: 'unavailable',
      scene_type: 'unknown',
      matches_expected_slot: false,
      confidence: 0,
      reason: 'vision_validation_failed',
      model
    };
  }
}

const AGENT_UPLOAD_SUBJECTS = Object.freeze(['property', 'id_document', 'person', 'logo', 'other']);

/**
 * What a picture an agent sends us is of (Arthur, 19 Dec 2026: next week the
 * team asks agents for a photo of themselves and their ID, and "agents might
 * send you random pictures"). One answer: a property, an identity document, a
 * person, a logo, or something else. `unavailable` when it cannot be told; the
 * caller then treats the picture as it always has.
 */
async function classifyAgentUploadImage({ imageDataUrl = '', providerScope = '' } = {}) {
  const unavailable = (reason) => ({ subject: 'unavailable', confidence: 0, id_side: '', reason });
  const rawImage = String(imageDataUrl || '').trim();
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(rawImage)) return unavailable('image_preview_missing');
  if (Math.floor((rawImage.length * 3) / 4) > 3_000_000) return unavailable('image_preview_too_large');
  const client = getClient(providerScope);
  if (!client) return unavailable('vision_provider_unavailable');
  const model = getTaskModel('whatsapp_photo', process.env.OPENAI_WHATSAPP_PHOTO_MODEL || 'gpt-4.1-mini', providerScope);
  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'An estate agent in Uganda sent this picture to a property website on WhatsApp. Say what it mainly shows. Return JSON only with: subject (property|id_document|person|logo|other), confidence (0..1), id_side (front|back|unknown, only for id_document), reason (short string). property: a building, a room, land, a plot, a construction site, or an advert for a property, even with people in it. id_document: an identity document, either side: a national ID card, passport page, driving permit, voter or refugee ID, an ID card with a chip or a machine-readable zone. person: a photo of a person (a selfie, a portrait, head and shoulders, a person standing), with no property as its subject. logo: a company logo, brand mark or business name design. other: anything else (a screenshot, a chat, a receipt, a land title, a map, a product).'
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What does this picture mainly show?' },
            { type: 'image_url', image_url: { url: rawImage, detail: 'low' } }
          ]
        }
      ]
    }, { preferJson: true });
    const parsed = safeJsonParse(completion?.choices?.[0]?.message?.content || '{}', {});
    const said = cleanText(parsed.subject, 20).toLowerCase().replace(/[\s-]+/g, '_');
    const subject = AGENT_UPLOAD_SUBJECTS.includes(said) ? said : 'other';
    const side = cleanText(parsed.id_side, 10).toLowerCase();
    const result = {
      subject,
      confidence: clamp(parsed.confidence || 0, 0, 1),
      id_side: subject === 'id_document' && ['front', 'back'].includes(side) ? side : '',
      reason: cleanText(parsed.reason, 160),
      model
    };
    await logAiModelEvent({
      eventType: 'whatsapp_agent_upload_classification',
      source: 'whatsapp',
      inputPayload: { image_bytes_approx: Math.floor((rawImage.length * 3) / 4) },
      outputPayload: result,
      modelName: model,
      qualityScore: result.confidence
    });
    return result;
  } catch (error) {
    logger.warn('WhatsApp agent upload classification failed:', error.message);
    return { ...unavailable('vision_classification_failed'), model };
  }
}

async function transcribeAudioFromUrl(mediaUrl, mediaType = 'audio/ogg', options = {}) {
  if (!mediaUrl) return null;
  if (String(mediaUrl).startsWith('data:')) {
    return transcribeAudioFromDataUrl(mediaUrl, mediaType, options);
  }
  const client = getClient(options.providerScope || '');
  if (!client) return null;

  try {
    const headers = {};
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      headers.Authorization = `Basic ${auth}`;
    } else if (process.env.WHATSAPP_ACCESS_TOKEN) {
      headers.Authorization = `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`;
    }

    const resp = await fetch(mediaUrl, { headers });
    if (!resp.ok) return null;

    const arrayBuffer = await resp.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return transcribeAudioBuffer(buffer, mediaType, {
      source: 'media_url',
      providerScope: options.providerScope || ''
    });
  } catch (error) {
    logger.warn('Audio transcription failed:', error.message);
    await logAiModelEvent({
      eventType: 'audio_transcription_error',
      source: 'whatsapp',
      inputPayload: { mediaType },
      outputPayload: {},
      modelName: model,
      errorMessage: error.message
    });
    return null;
  }
}

function buildFallbackListingIntelligence({ listing = {}, targetLanguage = 'en', includeAllLanguages = false }) {
  const typeLabel = listingTypeLabel(listing.listing_type);
  const title = cleanText(listing.title, 180) || `${typeLabel} in ${cleanText(listing.area, 80) || cleanText(listing.district, 80) || 'Uganda'}`;
  const district = cleanText(listing.district, 80);
  const area = cleanText(listing.area, 80);
  const priceText = formatUGX(listing.price);
  const beds = safeNumber(listing.bedrooms, 0);
  const baths = safeNumber(listing.bathrooms, 0);
  const propertyType = cleanText(listing.property_type, 80) || typeLabel;
  const amenities = toArray(listing.amenities).map((x) => cleanText(x, 60)).filter(Boolean).slice(0, 8);

  const canonicalDescription = [
    `${title} is available in ${area || district || 'Uganda'} at ${priceText}.`,
    beds > 0 ? `It offers ${beds} bedroom${beds > 1 ? 's' : ''}` : '',
    baths > 0 ? `and ${baths} bathroom${baths > 1 ? 's' : ''}` : '',
    `with ${propertyType.toLowerCase()} features suited for Uganda property seekers.`,
    amenities.length ? `Highlights include ${amenities.join(', ')}.` : ''
  ].filter(Boolean).join(' ');

  const canonicalAreaHighlights = [
    `${area || district || 'This area'} has strong local access to transport, schools, clinics, and day-to-day services in Uganda.`,
    'Please verify utilities, road access, and exact travel times during viewing.'
  ].join(' ');

  const translations = {};
  const targetCodes = includeAllLanguages
    ? Object.keys(SUPPORTED_AI_LANGUAGES)
    : [normalizeLanguageCode(targetLanguage)];

  targetCodes.forEach((code) => {
    translations[code] = {
      title,
      description: canonicalDescription,
      area_highlights: canonicalAreaHighlights
    };
  });

  return {
    model: 'template',
    generated_at: new Date().toISOString(),
    target_language: normalizeLanguageCode(targetLanguage),
    canonical: {
      rewritten_description: canonicalDescription,
      area_highlights: canonicalAreaHighlights,
      seo_title: title,
      seo_keywords: [typeLabel, district, area, propertyType].filter(Boolean),
      tags: [typeLabel.toLowerCase(), propertyType.toLowerCase(), district.toLowerCase()].filter(Boolean),
      quality_notes: ['Template intelligence fallback used because LLM provider is not configured or model response failed.']
    },
    translations
  };
}

async function generateListingIntelligence({
  listing = {},
  targetLanguage = 'en',
  includeAllLanguages = false,
  source = 'api'
}) {
  const safeListing = {
    listing_type: cleanText(listing.listing_type, 40).toLowerCase(),
    title: cleanText(listing.title, 220),
    description: cleanText(listing.description, 4000),
    district: cleanText(listing.district, 80),
    area: cleanText(listing.area, 80),
    price: safeNumber(listing.price, 0),
    price_period: cleanText(listing.price_period, 40),
    bedrooms: safeNumber(listing.bedrooms, 0),
    bathrooms: safeNumber(listing.bathrooms, 0),
    property_type: cleanText(listing.property_type, 80),
    amenities: toArray(listing.amenities).map((x) => cleanText(x, 80)).filter(Boolean).slice(0, 20),
    nearest_university: cleanText(listing.nearest_university, 120),
    commercial_intent: cleanText(listing.commercial_intent, 80),
    land_size_value: listing.land_size_value,
    land_size_unit: cleanText(listing.land_size_unit, 30)
  };

  const normalizedTargetLanguage = normalizeLanguageCode(targetLanguage);
  const fallback = buildFallbackListingIntelligence({
    listing: safeListing,
    targetLanguage: normalizedTargetLanguage,
    includeAllLanguages
  });

  const client = getClient();
  if (!client) {
    await logAiModelEvent({
      eventType: 'listing_intelligence',
      source,
      inputPayload: { listing: safeListing, targetLanguage: normalizedTargetLanguage, includeAllLanguages },
      outputPayload: fallback,
      modelName: 'template',
      language: normalizedTargetLanguage,
      qualityScore: 0.5
    });
    return fallback;
  }

  const languageCodes = includeAllLanguages
    ? Object.keys(SUPPORTED_AI_LANGUAGES)
    : [normalizedTargetLanguage];

  const model = getTaskModel('listing', process.env.OPENAI_LISTING_MODEL || 'gpt-4.1-mini');

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0.35,
      messages: [
        {
          role: 'system',
          content: `You are makaug's elite Uganda property intelligence model.
You write premium, trustworthy, plain-language property content for Uganda and East Africa audiences.
Return strict JSON with this schema:
{
  "canonical": {
    "rewritten_description": "string",
    "area_highlights": "string",
    "seo_title": "string",
    "seo_keywords": ["string"],
    "tags": ["string"],
    "quality_notes": ["string"]
  },
  "translations": {
    "en": {"title":"string","description":"string","area_highlights":"string"},
    "lg": {"title":"string","description":"string","area_highlights":"string"},
    "sw": {"title":"string","description":"string","area_highlights":"string"},
    "ac": {"title":"string","description":"string","area_highlights":"string"},
    "ny": {"title":"string","description":"string","area_highlights":"string"},
    "rn": {"title":"string","description":"string","area_highlights":"string"},
    "sm": {"title":"string","description":"string","area_highlights":"string"},
    "am": {"title":"string","description":"string","area_highlights":"string"},
    "ar": {"title":"string","description":"string","area_highlights":"string"}
  }
}
Rules:
- Keep claims factual and conservative.
- Do not invent exact distances unless provided.
- Keep rewritten_description between 80 and 220 words.
- Keep area_highlights between 35 and 90 words.
- Mention Uganda context naturally.
- Avoid legal risk language or guarantees.
- Use natural, non-robotic tone.
- Populate only requested languages: ${languageCodes.join(', ')}.`
        },
        {
          role: 'user',
          content: JSON.stringify({
            listing: safeListing,
            requested_languages: languageCodes,
            language_names: SUPPORTED_AI_LANGUAGES
          })
        }
      ]
    }, { preferJson: true });

    const raw = completion?.choices?.[0]?.message?.content || '{}';
    const parsed = safeJsonParse(raw, {});

    const canonical = parsed.canonical && typeof parsed.canonical === 'object'
      ? parsed.canonical
      : {};

    const rewrittenDescription = cleanText(
      canonical.rewritten_description || fallback.canonical.rewritten_description,
      5000
    );
    const areaHighlights = cleanText(
      canonical.area_highlights || fallback.canonical.area_highlights,
      3000
    );
    const seoTitle = cleanText(canonical.seo_title || fallback.canonical.seo_title, 220);
    const seoKeywords = toArray(canonical.seo_keywords)
      .map((x) => cleanText(x, 64))
      .filter(Boolean)
      .slice(0, 15);
    const tags = toArray(canonical.tags)
      .map((x) => cleanText(x, 40).toLowerCase())
      .filter(Boolean)
      .slice(0, 20);
    const qualityNotes = toArray(canonical.quality_notes)
      .map((x) => cleanText(x, 300))
      .filter(Boolean)
      .slice(0, 10);

    const translationsRaw = parsed.translations && typeof parsed.translations === 'object'
      ? parsed.translations
      : {};

    const translations = {};
    languageCodes.forEach((code) => {
      const tNode = translationsRaw[code] && typeof translationsRaw[code] === 'object'
        ? translationsRaw[code]
        : {};

      translations[code] = {
        title: cleanText(tNode.title || safeListing.title || fallback.translations[code]?.title || fallback.canonical.seo_title, 220),
        description: cleanText(tNode.description || rewrittenDescription, 5000),
        area_highlights: cleanText(tNode.area_highlights || areaHighlights, 3000)
      };
    });

    const result = {
      model,
      generated_at: new Date().toISOString(),
      target_language: normalizedTargetLanguage,
      canonical: {
        rewritten_description: rewrittenDescription,
        area_highlights: areaHighlights,
        seo_title: seoTitle,
        seo_keywords: seoKeywords.length ? seoKeywords : fallback.canonical.seo_keywords,
        tags: tags.length ? tags : fallback.canonical.tags,
        quality_notes: qualityNotes.length ? qualityNotes : []
      },
      translations
    };

    const event = await logAiModelEvent({
      eventType: 'listing_intelligence',
      source,
      inputPayload: { listing: safeListing, targetLanguage: normalizedTargetLanguage, includeAllLanguages },
      outputPayload: result,
      modelName: model,
      language: normalizedTargetLanguage,
      qualityScore: 0.85
    });

    if (event?.id) {
      result.event_id = event.id;
    }

    return result;
  } catch (error) {
    logger.warn('Listing intelligence generation failed:', error.message);
    const event = await logAiModelEvent({
      eventType: 'listing_intelligence_error',
      source,
      inputPayload: { listing: safeListing, targetLanguage: normalizedTargetLanguage, includeAllLanguages },
      outputPayload: fallback,
      modelName: model,
      language: normalizedTargetLanguage,
      qualityScore: 0.45,
      errorMessage: error.message
    });
    if (event?.id) {
      fallback.event_id = event.id;
    }
    return fallback;
  }
}

async function suggestWhatsappAssistantReply({
  userMessage = '',
  intent = 'unknown',
  language = 'en',
  context = {},
  source = 'whatsapp',
  providerScope = ''
}) {
  const link = buildIntentLink(intent);
  const languageCode = normalizeLanguageCode(language);
  const isOffPlanIntent = ['off_plan_search', 'off_plan_listing'].includes(normalizeIntent(intent));
  const fallbackText = isOffPlanIntent ? buildOffPlanAssistantText(intent) : buildLocalizedAssistantFallbackText(languageCode, link);
  const guardrail = languageGuardrail(languageCode);

  if (isOffPlanIntent) {
    await logAiModelEvent({
      eventType: 'assistant_reply',
      source,
      inputPayload: { userMessage, intent: normalizeIntent(intent), language: languageCode, context },
      outputPayload: { text: fallbackText, fallbackUsed: false, fallbackReason: 'verified_off_plan_workflow' },
      modelName: 'template',
      language: languageCode,
      qualityScore: 0.9
    });
    return { text: fallbackText, model: 'template', language: languageCode, requestedLanguage: languageCode, responseLanguage: 'en', fallbackUsed: languageCode !== 'en', fallbackReason: languageCode === 'en' ? null : 'off_plan_translation_not_reviewed' };
  }

  const client = getClient(providerScope);
  if (!client || shouldUseEnglishFallback(languageCode)) {
    await logAiModelEvent({
      eventType: 'assistant_reply',
      source,
      inputPayload: { userMessage, intent, language: languageCode, context },
      outputPayload: {
        text: fallbackText,
        fallbackUsed: shouldUseEnglishFallback(languageCode),
        fallbackReason: shouldUseEnglishFallback(languageCode) ? 'language_translation_not_reviewed' : 'template_provider_missing'
      },
      modelName: 'template',
      language: languageCode,
      qualityScore: 0.5
    });
    return {
      text: fallbackText,
      model: 'template',
      language: languageCode,
      requestedLanguage: languageCode,
      responseLanguage: shouldUseEnglishFallback(languageCode) ? 'en' : languageCode,
      fallbackUsed: shouldUseEnglishFallback(languageCode),
      fallbackReason: shouldUseEnglishFallback(languageCode) ? 'language_translation_not_reviewed' : 'template_provider_missing'
    };
  }

  const model = getTaskModel('reply', process.env.OPENAI_REPLY_MODEL || 'gpt-4.1-mini', providerScope);

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0.4,
      messages: [
        {
          role: 'system',
          content: `You are makaug.com WhatsApp property assistant for Uganda.
Produce a short typed reply in ${SUPPORTED_AI_LANGUAGES[languageCode]}.
Language guardrail: ${guardrail}
Current search model:
- Website search uses a manual area input plus a compact Location control.
- Homepage search has tabs for Rent, Buy, Commercial, Students, and Land plus a lower filter row for Property Type, Min Price, Max Price, Bedrooms, and Filters.
- Location search defaults to a 10 mile radius / 16.1 km.
- WhatsApp users can share location for a shared_location_search or search_near_me intent.
- Saved searches and alerts store property type, min/max price, bedrooms, advanced filters, location, and radius.
- If a location is outside Uganda, tell the user to choose a Ugandan area or search all Uganda.
- Never invent or hallucinate listings. If no real listing data is present, offer save search, create alert, WhatsApp help, or real nearby alternatives only when context includes them.
Requirements:
- Keep under 420 characters.
- Be practical and action-oriented.
- Include exactly one relevant makaug.com link.
- Use makaug WhatsApp card style when it helps: start with "*makaug.com* | *Short title*", then 2-4 compact lines with useful emoji labels and bold commands.
- Do not use yellow square, green square, or other colour-block emoji as brand marks.
- Do not repeat the same instruction, menu, greeting, or link twice.
- Avoid long paragraphs. Make every sentence earn its place.
- Do not include markdown tables.
Return strict JSON: {"text":"..."}`
        },
        {
          role: 'user',
          content: JSON.stringify({
            message: cleanText(userMessage, 1200),
            intent: normalizeIntent(intent),
            context,
            link
          })
        }
      ]
    }, { preferJson: true });

    const raw = completion?.choices?.[0]?.message?.content || '{}';
    const parsed = safeJsonParse(raw, {});
    const generatedText = cleanText(parsed.text || fallbackText, 1500);
    const fallbackUsed = looksLikeWrongNearbyLanguage(languageCode, generatedText);
    const text = fallbackUsed ? fallbackText : generatedText;

    const output = {
      text: text.includes('http') ? text : `${text}\n${link}`,
      model,
      requestedLanguage: languageCode,
      responseLanguage: fallbackUsed ? 'en' : languageCode,
      fallbackUsed,
      fallbackReason: fallbackUsed ? 'wrong_nearby_language_guard' : null
    };

    await logAiModelEvent({
      eventType: 'assistant_reply',
      source,
      inputPayload: { userMessage, intent, language: languageCode, context },
      outputPayload: output,
      modelName: model,
      language: languageCode,
      qualityScore: fallbackUsed ? 0.55 : 0.8
    });

    return output;
  } catch (error) {
    logger.warn('Assistant reply generation failed:', error.message);
    await logAiModelEvent({
      eventType: 'assistant_reply_error',
      source,
      inputPayload: { userMessage, intent, language: languageCode, context },
      outputPayload: { text: fallbackText },
      modelName: model,
      language: languageCode,
      qualityScore: 0.4,
      errorMessage: error.message
    });
    return { text: fallbackText, model: 'template_fallback' };
  }
}

async function translateFreeText({
  text = '',
  targetLanguage = 'en',
  sourceLanguage = 'en',
  context = '',
  source = 'api_free_text_translation'
}) {
  const inputText = cleanText(text, 5000);
  const target = normalizeLanguageCode(targetLanguage);
  const sourceLang = normalizeLanguageCode(sourceLanguage || 'en');
  const targetName = languageDisplayName(target);

  if (!inputText) {
    return {
      translated_text: '',
      language: target,
      source_language: sourceLang,
      model: 'none',
      fallbackUsed: false,
      fallbackReason: 'empty_text'
    };
  }

  if (target === sourceLang || target === 'en') {
    return {
      translated_text: inputText,
      language: target,
      source_language: sourceLang,
      model: 'original',
      fallbackUsed: false,
      fallbackReason: null
    };
  }

  const client = getClient();
  if (!client) {
    await logAiModelEvent({
      eventType: 'free_text_translation',
      source,
      inputPayload: { text: inputText, targetLanguage: target, sourceLanguage: sourceLang, context },
      outputPayload: { translated_text: inputText, fallbackUsed: true, fallbackReason: 'provider_missing' },
      modelName: 'template',
      language: target,
      qualityScore: 0.2
    });
    return {
      translated_text: inputText,
      language: target,
      source_language: sourceLang,
      model: 'template',
      fallbackUsed: true,
      fallbackReason: 'provider_missing'
    };
  }

  const model = getTaskModel('translation', process.env.OPENAI_TRANSLATION_MODEL || process.env.OPENAI_LISTING_MODEL || 'gpt-4.1-mini');

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0.15,
      messages: [
        {
          role: 'system',
          content: `Translate user-written Uganda property listing text into ${targetName}.
This is a private on-form auto-translated preview, not reviewed public copy.
Preserve meaning, numbers, prices, phone numbers, place names, district/area names, and URLs.
Do not add facts, promises, legal claims, or marketing exaggeration.
If the target is Rukiga or Runyankole, do not substitute Kinyarwanda.
Return strict JSON: {"translated_text":"..."}.`
        },
        {
          role: 'user',
          content: JSON.stringify({
            text: inputText,
            source_language: sourceLang,
            target_language: target,
            target_language_name: targetName,
            context: cleanText(context, 500)
          })
        }
      ]
    }, { preferJson: true });

    const parsed = safeJsonParse(completion?.choices?.[0]?.message?.content || '{}', {});
    const translatedText = cleanText(parsed.translated_text || parsed.translation || parsed.text || '', 5000);
    const fallbackUsed = !translatedText || translatedText === inputText;
    const output = {
      translated_text: translatedText || inputText,
      language: target,
      source_language: sourceLang,
      model,
      fallbackUsed,
      fallbackReason: fallbackUsed ? 'empty_or_unchanged_model_output' : null
    };

    await logAiModelEvent({
      eventType: 'free_text_translation',
      source,
      inputPayload: { text: inputText, targetLanguage: target, sourceLanguage: sourceLang, context },
      outputPayload: output,
      modelName: model,
      language: target,
      qualityScore: fallbackUsed ? 0.45 : 0.8
    });

    return output;
  } catch (error) {
    logger.warn('Free-text translation failed:', error.message);
    await logAiModelEvent({
      eventType: 'free_text_translation_error',
      source,
      inputPayload: { text: inputText, targetLanguage: target, sourceLanguage: sourceLang, context },
      outputPayload: { translated_text: inputText },
      modelName: model,
      language: target,
      qualityScore: 0.25,
      errorMessage: error.message
    });
    return {
      translated_text: inputText,
      language: target,
      source_language: sourceLang,
      model: 'template_fallback',
      fallbackUsed: true,
      fallbackReason: 'translation_error'
    };
  }
}

async function recordAiFeedback({ eventId = null, rating = null, label = '', notes = '', actorId = null }) {
  const safeRating = rating == null ? null : Math.max(1, Math.min(5, parseInt(rating, 10) || 0));
  const safeLabel = cleanText(label, 80).toLowerCase() || null;
  const safeNotes = cleanText(notes, 1000) || null;

  const result = await db.query(
    `INSERT INTO ai_model_feedback (event_id, rating, label, notes, actor_id)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, created_at`,
    [eventId || null, safeRating || null, safeLabel, safeNotes, actorId || null]
  );

  return result.rows[0] || null;
}

async function generateCampaignCopy({
  objective = '',
  audience = '',
  language = 'English',
  channel = 'whatsapp'
}) {
  const fallback = `makaug update: ${objective || 'New property opportunities available'}.\nReply with your preferred area and budget, and we will share matching listings.\n${PUBLIC_BASE_URL}`;
  const client = getClient();
  if (!client) {
    return {
      text: fallback,
      model: 'template'
    };
  }

  const model = getTaskModel('campaign', process.env.OPENAI_CAMPAIGN_MODEL || 'gpt-4.1-mini');

  try {
    const completion = await createChatCompletionResilient(client, {
      model,
      temperature: 0.4,
      messages: [
        {
          role: 'system',
          content: 'Write a short, compliant marketing message for makaug. Keep it human, clear, and under 500 chars. Mention opt-out by replying STOP.'
        },
        {
          role: 'user',
          content: JSON.stringify({ objective, audience, language, channel })
        }
      ]
    }, { preferJson: true });

    const parsed = safeJsonParse(completion?.choices?.[0]?.message?.content || '{}', {});
    const text = cleanText(parsed.text || parsed.message || '', 1000) || fallback;

    await logAiModelEvent({
      eventType: 'campaign_copy_generation',
      source: 'admin_campaigns',
      inputPayload: { objective, audience, language, channel },
      outputPayload: { text },
      modelName: model,
      language: normalizeLanguageCode(language),
      qualityScore: 0.8
    });

    return {
      text,
      model
    };
  } catch (error) {
    logger.warn('Campaign copy generation failed:', error.message);
    await logAiModelEvent({
      eventType: 'campaign_copy_generation_error',
      source: 'admin_campaigns',
      inputPayload: { objective, audience, language, channel },
      outputPayload: { text: fallback },
      modelName: model,
      qualityScore: 0.4,
      errorMessage: error.message
    });
    return {
      text: fallback,
      model: 'template_fallback'
    };
  }
}

module.exports = {
  INTENTS,
  SUPPORTED_AI_LANGUAGES,
  classifyWhatsappIntent,
  detectWhatsappLanguage,
  extractNaturalPropertyQuery,
  heuristicNaturalPropertyQuery,
  normalizeMultilingualSearchText,
  heuristicIntent,
  stripNonBudgetNumbers,
  transcribeAudioFromUrl,
  transcribeAudioFromDataUrl,
  classifyWhatsappListingPhoto,
  classifyAgentUploadImage,
  readPaymentReceipt,
  generateCampaignCopy,
  generateListingIntelligence,
  translateFreeText,
  suggestWhatsappAssistantReply,
  recordAiFeedback,
  logAiModelEvent,
  normalizeLanguageCode
};
