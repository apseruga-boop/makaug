// hreflang alternates for makaug's 9 languages.
// Language versions are the same page with ?lang=<code> (English is the plain URL);
// the browser applies the translation. Each alternate points at that URL, and
// x-default points at the plain URL, which is also every page's canonical.
'use strict';

const HREFLANG_LANGUAGES = ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar'];
const MARKER = 'data-makaug-hreflang';

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function languageHref(canonical, code) {
  if (code === 'en') return canonical;
  const hashIndex = canonical.indexOf('#');
  const base = hashIndex >= 0 ? canonical.slice(0, hashIndex) : canonical;
  const hash = hashIndex >= 0 ? canonical.slice(hashIndex) : '';
  // Drop any existing lang parameter so alternates never stack.
  const [path, query = ''] = base.split('?');
  const params = query.split('&').filter((part) => part && !/^lang=/i.test(part));
  params.push('lang=' + code);
  return path + '?' + params.join('&') + hash;
}

function renderHreflangLinks(canonical) {
  const links = HREFLANG_LANGUAGES.map((code) =>
    '<link rel="alternate" hreflang="' + code + '" href="' + escapeAttr(languageHref(canonical, code)) + '" ' + MARKER + '>');
  links.push('<link rel="alternate" hreflang="x-default" href="' + escapeAttr(languageHref(canonical, 'en')) + '" ' + MARKER + '>');
  return links.join('\n  ');
}

function injectHreflangAlternates(html) {
  if (typeof html !== 'string' || !html) return html;
  if (html.includes(MARKER)) return html;
  if (!/<\/head>/i.test(html)) return html;
  // Pages kept out of search (login, signup, staff, 404) get no alternates.
  if (/<meta\b(?=[^>]*name=["']robots["'])[^>]*content=["'][^"']*noindex/i.test(html)) return html;
  const canonicalTag = html.match(/<link\b(?=[^>]*rel=["']canonical["'])[^>]*>/i);
  if (!canonicalTag) return html;
  const href = canonicalTag[0].match(/href=["']([^"']+)["']/i);
  if (!href) return html;
  const canonical = href[1].replace(/&amp;/g, '&');
  if (!/^https:\/\//i.test(canonical)) return html;
  return html.replace(canonicalTag[0], () => canonicalTag[0] + '\n  ' + renderHreflangLinks(canonical));
}

module.exports = { HREFLANG_LANGUAGES, injectHreflangAlternates, renderHreflangLinks, languageHref };
