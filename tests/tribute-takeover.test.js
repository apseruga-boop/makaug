'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const {
  END_MS,
  isTributeTakeoverActive,
  isDeskPath,
  isCrawlerUA,
  shouldInjectSnippet,
  injectTributeTakeoverTags,
  stripTributeTakeoverTags,
  envFlag,
  BOOT_VERSION
} = require('../utils/tributeTakeoverWindow');

const windowJs = fs.readFileSync(path.join(root, 'assets/tribute-takeover/window.js'), 'utf8');
const bootJs = fs.readFileSync(path.join(root, 'assets/tribute-takeover/boot.js'), 'utf8');
const serverJs = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const page = '<!doctype html><html><head><title>makaug.com</title></head><body></body></html>';

const DURING = Date.parse('2026-12-06T12:00:00Z');
const LAST_SECOND = Date.parse('2026-12-08T18:59:59.500Z');
const AFTER = Date.parse('2026-12-08T19:00:00Z');

test('the takeover is on until 8 Dec 2026 19:00 London and off at that instant', () => {
  assert.equal(END_MS, Date.parse('2026-12-08T19:00:00Z'));
  assert.equal(isTributeTakeoverActive({ now: DURING, env: {} }), true);
  assert.equal(isTributeTakeoverActive({ now: LAST_SECOND, env: {} }), true);
  assert.equal(isTributeTakeoverActive({ now: AFTER, env: {} }), false);
  assert.equal(isTributeTakeoverActive({ now: Date.parse('2026-12-08T19:00:00+00:00'), env: {} }), false);
});

test('?tribute=off and TRIBUTE_TAKEOVER=off turn it off; preview can force it on', () => {
  assert.equal(isTributeTakeoverActive({ now: DURING, search: '?tribute=off', env: {} }), false);
  assert.equal(isTributeTakeoverActive({ now: DURING, env: { TRIBUTE_TAKEOVER: 'off' } }), false);
  assert.equal(envFlag({ TRIBUTE_TAKEOVER: 'off' }), 'off');
  assert.equal(isTributeTakeoverActive({ now: AFTER, search: '?tribute=preview', env: {} }), true);
  assert.equal(isTributeTakeoverActive({ now: AFTER, env: { TRIBUTE_TAKEOVER: 'on' } }), true);
  assert.equal(isTributeTakeoverActive({
    now: DURING,
    search: '?tribute_at=2026-12-08T19:00:00Z',
    env: {}
  }), false);
  assert.equal(isTributeTakeoverActive({
    now: AFTER,
    search: '?tribute_at=2026-12-07T12:00:00Z',
    env: {}
  }), true);
});

test('King, staff and admin paths never get the takeover', () => {
  const paths = [
    '/king', '/king/overview', '/admin', '/admin/users',
    '/staff-dashboard', '/staff-dashboard/review/abc', '/staff-setup',
    '/staff', '/account', '/dashboard', '/login'
  ];
  for (const p of paths) {
    assert.equal(isDeskPath(p), true, p);
    assert.equal(isTributeTakeoverActive({ now: DURING, pathname: p, env: {} }), false, p);
    const html = injectTributeTakeoverTags(page, { pathname: p, now: DURING, env: {} });
    assert.doesNotMatch(html, /tribute-takeover/, p);
  }
  assert.equal(isDeskPath('/'), false);
  assert.equal(isDeskPath('/land/kira-wakiso'), false);
  assert.equal(isDeskPath('/property/abc'), false);
  assert.equal(isDeskPath('/short-term'), false);
});

test('crawler user agents are skipped for injection even during the window', () => {
  assert.equal(isCrawlerUA('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isCrawlerUA('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'), true);
  assert.equal(isCrawlerUA('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'), true);
  assert.equal(isCrawlerUA('Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36'), false);
  assert.equal(shouldInjectSnippet({
    now: DURING,
    pathname: '/',
    env: {},
    userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
  }), false);
  assert.equal(shouldInjectSnippet({
    now: DURING,
    pathname: '/',
    env: {},
    userAgent: 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36'
  }), true);
});

test('public HTML receives the deferred boot script during the window, not after', () => {
  const on = injectTributeTakeoverTags(page, { pathname: '/', now: DURING, env: {} });
  assert.match(on, /assets\/tribute-takeover\/window\.js/);
  assert.match(on, /assets\/tribute-takeover\/boot\.js/);
  assert.match(on, /defer/);
  const off = injectTributeTakeoverTags(page, { pathname: '/', now: AFTER, env: {} });
  assert.doesNotMatch(off, /tribute-takeover/);
  const again = injectTributeTakeoverTags(on, { pathname: '/', now: DURING, env: {} });
  assert.equal(again, on);
  const stripped = stripTributeTakeoverTags(on);
  assert.doesNotMatch(stripped, /tribute-takeover/);
  assert.match(serverJs, /injectTributeTakeoverTags/);
  assert.match(serverJs, /stripTributeTakeoverTags/);
  const sendAt = serverJs.indexOf('function sendTextResponse');
  const injectAt = serverJs.indexOf('injectTributeTakeoverTags(html', sendAt);
  assert.ok(injectAt > sendAt);
});

test('the boot script waits for load, creates the video only when opening, and hard-stops after the cutoff', () => {
  assert.match(bootJs, /requestIdleCallback|addEventListener\('load'/);
  assert.match(bootJs, /document\.createElement\('video'\)/);
  assert.match(bootJs, /preload['"]?\s*,\s*['"]metadata|preload = 'metadata'/);
  assert.match(bootJs, /playsinline/);
  assert.match(bootJs, /sessionStorage/);
  assert.match(bootJs, /Tap for sound/);
  assert.match(bootJs, /aria-label',\s*'Close'/);
  assert.match(bootJs, /ended/);
  assert.match(bootJs, /Escape/);
  assert.match(windowJs, /2026-12-08T19:00:00Z/);
  assert.match(bootJs, /chameleone-' \+ kind \+ '\.mp4/);
  assert.match(bootJs, /poster-' \+ kind \+ '\.webp/);
  assert.doesNotMatch(bootJs, /makaug\.com branding|List your|WhatsApp us|Sign up/i);
  assert.equal(BOOT_VERSION, '20261206-tribute1');
});

test('compressed tribute media is present, H.264 with faststart, and reasonably small', () => {
  const files = {
    'chameleone-mobile.mp4': { max: 8 * 1024 * 1024, min: 200 * 1024 },
    'chameleone-desktop.mp4': { max: 7 * 1024 * 1024, min: 200 * 1024 },
    'poster-mobile.webp': { max: 200 * 1024, min: 8 * 1024 },
    'poster-desktop.webp': { max: 200 * 1024, min: 4 * 1024 }
  };
  for (const [name, bounds] of Object.entries(files)) {
    const full = path.join(root, 'assets/tribute-takeover', name);
    const bytes = fs.readFileSync(full);
    assert.ok(bytes.length >= bounds.min, `${name} too small: ${bytes.length}`);
    assert.ok(bytes.length <= bounds.max, `${name} too large: ${bytes.length}`);
    if (name.endsWith('.mp4')) {
      const moov = bytes.indexOf(Buffer.from('moov'));
      const mdat = bytes.indexOf(Buffer.from('mdat'));
      assert.ok(moov > 0 && moov < mdat, `${name} must be faststart (moov before mdat)`);
    } else {
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    }
  }
});
