'use strict';

/**
 * King > Team & calls > Team performance showed one caller twice (21 Dec 2026):
 * once under a short first name from the Agent 007 staff list, with the
 * default 40-a-day target, and once under their own calling login.
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../config/database');
const intake = require('../services/whatsappEmployeeIntakeService');
const calling = require('../services/callingScreen');

// Made-up numbers.
const JO_PHONE = '+256700000901';
const KIM_PHONE = '+256700000902';

function fakeDb({ usedShortKeys = [] } = {}) {
  const orig = db.query;
  db.query = async (sql, params = []) => {
    const s = String(sql);
    if (/FROM billing_settings/.test(s)) {
      return { rows: [{ key: 'agent007_staff', value: [{ name: 'Kim Test', phone: KIM_PHONE }, { name: 'Jo', phone: JO_PHONE }] }] };
    }
    if (/FROM commission_staff/.test(s)) {
      return { rows: [
        { person_key: 'ronald', name: 'Ronald', role: 'closer', active: true, rate_pct: 20, user_id: 'u-ronald' },
        { person_key: 'josie', name: 'Josie Testname', role: 'closer', active: true, rate_pct: 20, user_id: 'u-josie' }
      ] };
    }
    if (/RIGHT\(REGEXP_REPLACE\(COALESCE\(phone/.test(s)) {
      return { rows: [
        { person_key: 'ronald', phone9: '700000189' },
        { person_key: 'kim', phone9: '700000902' },
        { person_key: 'josie', phone9: '700000901' }
      ] };
    }
    if (/FROM users WHERE role = 'moderator' AND status = 'active'/.test(s)) {
      return { rows: [
        { user_id: 'u-ronald', person_key: 'ronald', full_name: 'Ronald Makaug', sandbox: false },
        { user_id: 'u-kim', person_key: 'kim', full_name: 'Kim Test', sandbox: false },
        { user_id: 'u-josie', person_key: 'josie', full_name: 'Josie Testname', sandbox: false }
      ] };
    }
    if (/FROM call_attempts WHERE person_key = \$1 UNION ALL/.test(s)) {
      return { rows: usedShortKeys.includes(params[0]) ? [{ '?column?': 1 }] : [] };
    }
    if (/SELECT DISTINCT person_key FROM call_targets/.test(s)) return { rows: [{ person_key: 'josie' }] };
    return { rows: [] };
  };
  return () => { db.query = orig; };
}

test('a short first name on the Agent 007 staff list does not make a second card for the same caller', async () => {
  const restore = fakeDb();
  try {
    const keys = (await calling.loadCallers()).map((p) => p.key);
    assert.ok(keys.includes('josie'), 'the login card stays');
    assert.ok(!keys.includes('jo'), 'the short-name duplicate is gone');
    assert.ok(keys.includes('kim'), 'someone whose short name is their own key is untouched');
    assert.ok(keys.includes('ronald') && keys.includes('arthur'), 'Arthur and Ronald stay');
    const josie = (await calling.loadCallers()).find((p) => p.key === 'josie');
    assert.strictEqual(josie.name, 'Josie Testname');
    assert.strictEqual(josie.user_id, 'u-josie');
  } finally { restore(); intake.rememberAgent007Staff([]); }
});

test('a short name that has calls of its own is kept, so no history is hidden', async () => {
  const restore = fakeDb({ usedShortKeys: ['jo'] });
  try {
    const keys = (await calling.loadCallers()).map((p) => p.key);
    assert.ok(keys.includes('jo') && keys.includes('josie'));
  } finally { restore(); intake.rememberAgent007Staff([]); }
});

test.after(async () => { await db.pool?.end?.().catch(() => null); });
