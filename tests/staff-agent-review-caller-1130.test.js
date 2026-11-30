'use strict';

// 30 Nov 2026: Ronald's "Agent properties to review" page was blank or slow.
// The one waiting listing sits in the broker list; a calling-team login never
// loaded the queue on dashboard start, swallowed errors, and left Reports
// on "loading". The approval integrity check is unchanged.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('a caller login loads the review queue through allowed endpoints only', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /if \(staffLoginIsCallerOnly\(\)\) \{/);
  assert.match(app, /if \(typeof staffLoadAgentReviewQueue === "function"\) staffLoadAgentReviewQueue\(\);/);
  assert.match(app, /The review queue uses the allowed \/api\/staff\/properties\/review-queue/);
  assert.doesNotMatch(app, /if \(staffLoginIsCallerOnly\(\)\) \{[\s\S]{0,200}\/api\/staff\/dashboard/);
});

test('staffLoadAgentReviewQueue paints loading and errors and keeps a successful load if auth is still warming up', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /Loading agent properties to review/);
  assert.match(app, /Agent properties could not be loaded/);
  assert.match(app, /if \(identity && !staffDashboardRequestMatchesUser\(identity\)\) return false;/);
  assert.match(app, /empty_is_authoritative: true/);
  assert.match(app, /onclick="staffLoadAgentReviewQueue\(\)"/);
});

test('an empty main list points at the broker list when that is where the waiting listing is', () => {
  const app = read('assets/makaug-app.js');
  assert.match(app, /The waiting agent listing is in Broker listings review above/);
  assert.doesNotMatch(
    app,
    /staffHeaderPendingReviewCount\(\) > 0 && staffReviewQueueState\.broker\.rows\.length/
  );
});

test('callers do not see the reports column stuck on loading, and can still approve through the review routes', () => {
  const desk = read('assets/staff-desk.js');
  assert.match(desk, /body\.sd-on\.sd-caller #staff-review-side\{display:none!important\}/);
  assert.match(read('index.html'), /id="staff-review-side"/);
  const auth = read('middleware/auth.js');
  assert.match(auth, /CALLER_REVIEW_ALLOWED/);
  assert.match(auth, /review-queue/);
  assert.match(auth, /preview\|id-document\|review/);
  assert.ok(auth.includes("[0-9a-f-]{36}"));
});

test('the review-queue COUNT only runs when the page is not already complete', () => {
  const src = read('routes/staff.js');
  assert.match(src, /else if \(!hasMore\) \{/);
  assert.match(src, /row: \{ total: offset \+ rows\.length \}/);
  // The approval integrity check on the review PATCH is left as it is.
  assert.match(src, /router\.patch\(\'\/properties\/:id\/review\'/);
});
