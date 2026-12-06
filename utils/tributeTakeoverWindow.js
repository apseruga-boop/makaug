'use strict';

const windowApi = require('../assets/tribute-takeover/window.js');

const BOOT_VERSION = '20261206-tribute1';
const SNIPPET_MARK = '/assets/tribute-takeover/boot.js';
const SCRIPT_TAG = /\s*<script\b[^>]*\/assets\/tribute-takeover\/(?:window|boot)\.js[^>]*><\/script>/gi;

function tributeTakeoverTags(version) {
  const v = version || BOOT_VERSION;
  return [
    `  <script src="/assets/tribute-takeover/window.js?v=${v}" defer></script>`,
    `  <script src="/assets/tribute-takeover/boot.js?v=${v}" defer></script>`
  ].join('\n') + '\n';
}

function stripTributeTakeoverTags(html) {
  return String(html || '').replace(SCRIPT_TAG, '');
}

function injectTributeTakeoverTags(html, opts) {
  opts = opts || {};
  const source = String(html || '');
  if (!source.includes('</head>')) return source;
  if (!windowApi.isTributeTakeoverActive(opts)) return stripTributeTakeoverTags(source);
  if (source.includes(SNIPPET_MARK)) return source;
  return source.replace(/<\/head>/i, `${tributeTakeoverTags(opts.version)}</head>`);
}

module.exports = Object.assign({
  BOOT_VERSION,
  tributeTakeoverTags,
  injectTributeTakeoverTags,
  stripTributeTakeoverTags
}, windowApi);
