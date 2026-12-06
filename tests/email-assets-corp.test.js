'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EMAIL_ICON = path.join(ROOT, 'assets/email/makaug-icon-192.png');
const SITE_ICON = path.join(ROOT, 'assets/icons/makaug-icon-192.png');

test('email icon is a PNG copy of the site icon', () => {
  const email = fs.readFileSync(EMAIL_ICON);
  const site = fs.readFileSync(SITE_ICON);
  assert.equal(email[0], 0x89);
  assert.equal(email.toString('ascii', 1, 4), 'PNG');
  assert.equal(
    crypto.createHash('sha256').update(email).digest('hex'),
    crypto.createHash('sha256').update(site).digest('hex')
  );
});

test('only /assets/email/ is served with CORP cross-origin and a long public cache', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /helmet\(\{[\s\S]*?crossOriginEmbedderPolicy: false[\s\S]*?\}\)/);
  assert.doesNotMatch(server, /crossOriginResourcePolicy:\s*\{\s*policy:\s*['"]cross-origin['"]/);
  assert.match(server, /app\.use\(\s*['"]\/assets\/email['"]/);
  assert.match(
    server,
    /app\.use\(\s*['"]\/assets\/email['"][\s\S]{0,400}Cross-Origin-Resource-Policy['"],\s*['"]cross-origin['"]/
  );
  assert.match(server, /const EMAIL_ASSET_CACHE_CONTROL = 'public, max-age=31536000';/);
  assert.match(server, /function isEmailAssetUrl\(/);
  assert.match(
    server,
    /setHeaders\(res, filePath\) \{[\s\S]{0,300}staticCacheControlForUrl\(req\.originalUrl \|\| req\.url\)/
  );
  assert.match(
    server,
    /isEmailAssetUrl\(url\)[\s\S]{0,200}Cross-Origin-Resource-Policy['"],\s*['"]cross-origin['"][\s\S]{0,200}EMAIL_ASSET_CACHE_CONTROL/
  );
  // Default unversioned assets stay on the one-hour public cache.
  assert.match(server, /const UNVERSIONED_STATIC_CACHE_CONTROL = 'public, max-age=3600';/);
});
