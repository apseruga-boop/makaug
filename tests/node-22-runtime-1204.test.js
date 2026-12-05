'use strict';

/**
 * 4 Dec 2026. makaug moves from Node 20, whose support ended in 2026, to Node
 * 22. Node 22 carries OpenSSL 3.5, which speaks the post-quantum key exchange
 * (X25519MLKEM768) on the connections the server makes itself, as the browser
 * side already does through Cloudflare.
 *
 * 5 Dec 2026: the server still ran Node 20.20.2 a day later. Render takes the
 * version from a .node-version file before package.json ("Using Node.js
 * version 20.20.2 via /opt/render/project/src/.node-version"), and a
 * .node-version saying 20 had come in with an unrelated change on 22 Nov.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('package.json and its lockfile ask for Node 22', () => {
  assert.strictEqual(JSON.parse(read('package.json')).engines.node, '22.x');
  assert.strictEqual(JSON.parse(read('package-lock.json')).packages[''].engines.node, '22.x');
});

test('the .node-version Render reads first says 22, and nothing else pins another version', () => {
  assert.strictEqual(read('.node-version').trim(), '22');
  assert.ok(!fs.existsSync(path.join(__dirname, '..', '.nvmrc')) || read('.nvmrc').trim().startsWith('22'), '.nvmrc, if there is one, says 22 too');
});

test('staff can see which Node and OpenSSL the live server runs', () => {
  const admin = read('routes/admin.js');
  const start = admin.indexOf("router.get('/whatsapp/outbox-health'");
  const end = admin.indexOf('router.', start + 10);
  assert.match(admin.slice(start, end), /server: \{ node: process\.versions\.node, openssl: process\.versions\.openssl \}/);
});

test('these tests run on Node 22 or later', () => {
  assert.ok(Number(process.versions.node.split('.')[0]) >= 22, process.versions.node);
});
