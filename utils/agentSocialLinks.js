'use strict';

// Validation, normalization, and merging of agent social media profile links.

const SOCIAL_PLATFORMS = Object.freeze([
  { key: 'facebook', label: 'Facebook', icon: 'fab fa-facebook', flatKeys: ['facebook_url', 'facebook'] },
  { key: 'instagram', label: 'Instagram', icon: 'fab fa-instagram', flatKeys: ['instagram_url', 'instagram'] },
  { key: 'tiktok', label: 'TikTok', icon: 'fab fa-tiktok', flatKeys: ['tiktok_url', 'tiktok'] },
  { key: 'x', label: 'X', icon: 'fab fa-x-twitter', flatKeys: ['x_url', 'twitter_url', 'twitter'] },
  { key: 'youtube', label: 'YouTube', icon: 'fab fa-youtube', flatKeys: ['youtube_url', 'youtube', 'youtube_channel_url'] },
  { key: 'linkedin', label: 'LinkedIn', icon: 'fab fa-linkedin', flatKeys: ['linkedin_url', 'linkedin'] },
  { key: 'website', label: 'Website', icon: 'fas fa-globe', flatKeys: ['website_url', 'website'] }
]);

const PLATFORM_PREFIX = {
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  tiktok: 'https://www.tiktok.com/@',
  x: 'https://x.com/',
  youtube: 'https://www.youtube.com/@',
  linkedin: 'https://www.linkedin.com/in/'
};

function sanitizeSocialUrl(rawValue, platformKey = '') {
  const raw = String(rawValue == null ? '' : rawValue).trim().slice(0, 300);
  if (!raw) return '';

  if (/^(javascript|data|vbscript|file):/i.test(raw)) return '';

  let candidate = raw;
  if (/^@[A-Za-z0-9._-]{2,80}$/.test(candidate) && PLATFORM_PREFIX[platformKey]) {
    candidate = PLATFORM_PREFIX[platformKey] + candidate.slice(1);
  } else if (!/^https?:\/\//i.test(candidate)) {
    if (/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+([/?#].*)?$/.test(candidate)) {
      candidate = 'https://' + candidate;
    } else {
      return '';
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return parsed.toString();
  } catch (_) {
    return '';
  }
}

function normalizeSocialLinks(input = {}) {
  if (!input || typeof input !== 'object') return {};
  const nested = input.social_links && typeof input.social_links === 'object' ? input.social_links : {};
  const out = {};
  for (const platform of SOCIAL_PLATFORMS) {
    let raw = nested[platform.key];
    if (raw == null && platform.key === 'x') raw = nested.twitter;
    if (raw == null) {
      for (const flat of platform.flatKeys) {
        if (input[flat] != null && String(input[flat]).trim() !== '') {
          raw = input[flat];
          break;
        }
      }
    }
    const cleaned = sanitizeSocialUrl(raw, platform.key);
    if (cleaned) out[platform.key] = cleaned;
  }
  return out;
}

function parseSocialLinksPatch(body = {}, existing = {}) {
  if (!body || typeof body !== 'object') {
    return { hasUpdate: false, links: normalizeSocialLinks({ social_links: existing }), invalid: [] };
  }
  const hasNested = body.social_links && typeof body.social_links === 'object';
  const hasFlat = SOCIAL_PLATFORMS.some((p) => p.flatKeys.some((k) => Object.prototype.hasOwnProperty.call(body, k)));
  if (!hasNested && !hasFlat) {
    return { hasUpdate: false, links: normalizeSocialLinks({ social_links: existing }), invalid: [] };
  }

  const merged = { ...normalizeSocialLinks({ social_links: existing }) };
  const invalid = [];

  for (const platform of SOCIAL_PLATFORMS) {
    let provided = false;
    let raw;
    if (hasNested && Object.prototype.hasOwnProperty.call(body.social_links, platform.key)) {
      provided = true;
      raw = body.social_links[platform.key];
    } else if (hasNested && platform.key === 'x' && Object.prototype.hasOwnProperty.call(body.social_links, 'twitter')) {
      provided = true;
      raw = body.social_links.twitter;
    } else {
      for (const flat of platform.flatKeys) {
        if (Object.prototype.hasOwnProperty.call(body, flat)) {
          provided = true;
          raw = body[flat];
          break;
        }
      }
    }
    if (!provided) continue;
    const trimmed = String(raw == null ? '' : raw).trim();
    if (!trimmed) {
      delete merged[platform.key];
      continue;
    }
    const cleaned = sanitizeSocialUrl(trimmed, platform.key);
    if (!cleaned) {
      invalid.push(platform.key);
    } else {
      merged[platform.key] = cleaned;
    }
  }

  return { hasUpdate: true, links: merged, invalid };
}

function mergeAgentSocialFields(row = {}) {
  const fromLegacy = normalizeSocialLinks({
    youtube_url: row.youtube_url,
    tiktok_url: row.tiktok_url,
    facebook_url: row.facebook_url,
    instagram_url: row.instagram_url,
    x_url: row.x_url,
    linkedin_url: row.linkedin_url,
    website_url: row.website_url
  });
  const fromDb = normalizeSocialLinks({ social_links: row.social_links });
  const combined = { ...fromLegacy, ...fromDb };
  return {
    social_links: combined,
    facebook_url: combined.facebook || null,
    instagram_url: combined.instagram || null,
    tiktok_url: combined.tiktok || null,
    x_url: combined.x || null,
    youtube_url: combined.youtube || null,
    linkedin_url: combined.linkedin || null,
    website_url: combined.website || null
  };
}

module.exports = {
  SOCIAL_PLATFORMS,
  sanitizeSocialUrl,
  normalizeSocialLinks,
  parseSocialLinksPatch,
  mergeAgentSocialFields
};
