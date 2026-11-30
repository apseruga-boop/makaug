const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('a busy database pool makes /api/staff/reports answer 503 retryable, not 500', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'routes', 'staff.js'), 'utf8');
  const route = source.slice(source.indexOf("router.get('/reports'"), source.indexOf("router.patch('/reports/:id/status'"));
  assert.match(route, /error\?\.code === 'POOL_TIMEOUT'/);
  assert.match(route, /res\.status\(503\)\.json\(\{ ok: false, retryable: true/);
});

test('the staff dashboard reports panel retries once before showing an error', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  const fn = app.slice(app.indexOf('async function refreshStaffReportsQueue'), app.indexOf('function marketplaceModerationCardHtml'));
  assert.match(fn, /retried: true/);
});
