'use strict';

// In memory of Jose Chameleone (1979–2026). A full-page tribute video plays
// when someone opens a public makaug.com page, until Tuesday 8 Dec 2026
// 19:00 London time (2026-12-08T19:00:00Z). After that this module says no,
// so the overlay turns off without a second deploy. Remove the files after
// that time (see the opening PR).
//
// Kill switch: ?tribute=off  or  TRIBUTE_TAKEOVER=off
// Preview:     ?tribute=preview  or  TRIBUTE_TAKEOVER=on
// Forced clock for QA: ?tribute_at=2026-12-08T19:00:00Z

(function (root) {
  var END_MS = Date.parse('2026-12-08T19:00:00Z');
  var DESK = /^\/(king|admin|staff|staff-dashboard|staff-setup|account|dashboard|student-dashboard|broker-dashboard|field-agent-dashboard|advertiser-dashboard|crm|revenue|moderation|notifications|payments|contracts|whatsapp-inbox|login|signup|register|logout|forgot-password|reset-password)(\/|$)/i;
  var CRAWLER_UA = /googlebot|bingbot|bingpreview|slurp|duckduckbot|baiduspider|yandex(?:bot)?|facebookexternalhit|facebot|meta-externalagent|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp\/|applebot|bytespider|petalbot|semrush(?:bot)?|ahrefsbot|dotbot|ia_archiver|gptbot|claudebot|anthropic|ccbot|chatgpt-user|amazonbot/i;

  function envFlag(env) {
    var raw = '';
    if (env && env.TRIBUTE_TAKEOVER != null) raw = env.TRIBUTE_TAKEOVER;
    raw = String(raw || '').trim().toLowerCase();
    if (raw === 'off' || raw === '0' || raw === 'false' || raw === 'no') return 'off';
    if (raw === 'on' || raw === '1' || raw === 'true' || raw === 'yes' || raw === 'preview') return 'on';
    return 'auto';
  }

  function paramsOf(search) {
    if (search && typeof search.get === 'function') return search;
    var raw = String(search == null ? '' : search);
    var q = raw.indexOf('?') >= 0 ? raw.slice(raw.indexOf('?') + 1) : (raw.charAt(0) === '?' ? raw.slice(1) : raw);
    if (q.indexOf('#') >= 0) q = q.slice(0, q.indexOf('#'));
    return new URLSearchParams(q);
  }

  function pathOf(pathname) {
    var path = String(pathname || '').split('?')[0].split('#')[0] || '/';
    if (path.length > 1 && path.slice(-1) === '/') path = path.slice(0, -1);
    return path || '/';
  }

  function isDeskPath(pathname) {
    return DESK.test(pathOf(pathname));
  }

  function flagValue(params, name) {
    return String(params.get(name) || '').trim().toLowerCase();
  }

  function isCrawlerUA(userAgent) {
    return CRAWLER_UA.test(String(userAgent || ''));
  }

  function clockMs(opts, params) {
    var at = params.get('tribute_at');
    if (at) {
      var parsed = Date.parse(at);
      if (isFinite(parsed)) return parsed;
    }
    if (opts && opts.now != null) {
      var n = Number(opts.now);
      if (isFinite(n)) return n;
    }
    return Date.now();
  }

  function isOn(opts) {
    opts = opts || {};
    if (isDeskPath(opts.pathname || '')) return false;
    var flag = envFlag(opts.env || (typeof process !== 'undefined' ? process.env : {}));
    if (flag === 'off') return false;
    var params = paramsOf(opts.search || '');
    var tribute = flagValue(params, 'tribute');
    if (tribute === 'off' || tribute === '0' || tribute === 'false' || tribute === 'no') return false;
    if (flag === 'on') return true;
    if (tribute === 'preview' || tribute === 'on' || tribute === '1' || tribute === 'true' || tribute === 'yes') return true;
    var t = clockMs(opts, params);
    return t < END_MS;
  }

  function shouldInjectSnippet(opts) {
    opts = opts || {};
    if (isCrawlerUA(opts.userAgent)) return false;
    return isOn(opts);
  }

  var api = {
    END_MS: END_MS,
    envFlag: envFlag,
    isDeskPath: isDeskPath,
    isCrawlerUA: isCrawlerUA,
    isTributeTakeoverActive: isOn,
    shouldInjectSnippet: shouldInjectSnippet
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TributeTakeoverWindow = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
