'use strict';

/**
 * 9 Dec 2026, Arthur: a member of staff with admin access gets "the same
 * notifications as I get ... the morning notification". The owner's notices
 * went to lists set on the server (the lead desk's alerts and morning report,
 * "agent removed", the AI CEO report, the owner numbers payment-link and
 * welcome notices go to); she was on none of them. The people who get the
 * owner's notices are now saved once in King (`notice_copies`) and added to
 * every one of those lists. They get the notices, not the owner's commands.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const copies = require('../services/teamNoticeCopiesService');
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const OWNER = '+447000000202';
const STAFF = { name: 'Test Staff', phone: '+447000000302' };

function withCopies(list, run) {
  const before = copies.noticeCopies().map((member) => ({ ...member, phone: `+${member.phone}` }));
  copies.rememberNoticeCopies(list);
  try { return run(); } finally { copies.rememberNoticeCopies(before); }
}

function withEnv(values, run) {
  const saved = {};
  for (const [key, value] of Object.entries(values)) {
    saved[key] = process.env[key];
    if (value == null) delete process.env[key]; else process.env[key] = value;
  }
  try { return run(); } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test('nobody saved: every list is exactly as it was', () => {
  withCopies([], () => {
    const list = ['+447000000202', '123'];
    assert.strictEqual(copies.withNoticeCopies(list), list);
    assert.deepStrictEqual(copies.noticeCopyPhones(), []);
  });
});

test('somebody saved: added after the list, once, and a name and a full number are needed', () => {
  withCopies([STAFF], () => {
    assert.deepStrictEqual(copies.withNoticeCopies([OWNER]), [OWNER, '+447000000302']);
    assert.deepStrictEqual(copies.withNoticeCopies([OWNER, '0447000000302']), [OWNER, '0447000000302'], 'already on it: not twice');
    assert.deepStrictEqual(copies.withNoticeCopies([]), ['+447000000302']);
  });
  const { staff, rejected } = copies.parseNoticeCopies([{ name: 'No Number' }, { phone: '+447000000303' }, STAFF]);
  assert.deepStrictEqual(staff.map((member) => member.name), ['Test Staff']);
  assert.strictEqual(rejected.length, 2);
});

test('the lead desk: new requests, reminders, the morning report and team notes go to them too', async () => {
  const desk = require('../services/leadDeskService');
  const saved = { alert: process.env.LEAD_DESK_ALERT_WHATSAPP, report: process.env.LEAD_DESK_REPORT_WHATSAPP, ceo: process.env.AI_CEO_REPORT_WHATSAPP_RECIPIENTS };
  process.env.LEAD_DESK_ALERT_WHATSAPP = OWNER;
  process.env.LEAD_DESK_REPORT_WHATSAPP = OWNER;
  delete process.env.AI_CEO_REPORT_WHATSAPP_RECIPIENTS;
  try {
    copies.rememberNoticeCopies([STAFF]);
    assert.deepStrictEqual(desk.alertRecipients(), [OWNER, '+447000000302'], 'new requests, reminders, customers who wrote back');
    assert.deepStrictEqual(desk.reportRecipients(), [OWNER, '+447000000302'], 'the morning report');
    const team = await desk.teamRecipientsNow({ query: async () => ({ rows: [] }) }, []);
    assert.ok(team.some((to) => String(to).endsWith('000000302')), 'notes to the team');
    copies.rememberNoticeCopies([]);
    assert.deepStrictEqual(desk.alertRecipients(), [OWNER]);
    assert.deepStrictEqual(desk.reportRecipients(), [OWNER]);
  } finally {
    copies.rememberNoticeCopies([]);
    for (const [key, value] of [['LEAD_DESK_ALERT_WHATSAPP', saved.alert], ['LEAD_DESK_REPORT_WHATSAPP', saved.report], ['AI_CEO_REPORT_WHATSAPP_RECIPIENTS', saved.ceo]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('"agent removed", the AI CEO report and the payment-link and welcome notices go to them too', () => {
  const goodbye = require('../services/agentGoodbyeService');
  withCopies([STAFF], () => {
    const removal = goodbye.removalAlertRecipients({ AGENT_REMOVED_ALERT_WHATSAPP: OWNER });
    assert.deepStrictEqual(removal, [OWNER, '+447000000302']);
  });
  assert.match(read('services/aiCeoControlService.js'), /withNoticeCopies\(getConfiguredReportWhatsappRecipients\(\)\)/);
  const bot = read('routes/whatsapp.js');
  const payLink = bot.slice(bot.indexOf('async function sendStaffPayLink('), bot.indexOf('async function sendStaffPayLink(') + 6000);
  assert.match(payLink, /for \(const copy of require\('\.\.\/services\/teamNoticeCopiesService'\)\.noticeCopyPhones\(\)\)/, 'the staff payment link: told it waits, and when it goes');
  const admin = read('routes/admin.js');
  const welcome = admin.slice(admin.indexOf('async function queueAgentFeeLink('), admin.indexOf('async function queueAgentFeeLink(') + 3000);
  assert.match(welcome, /for \(const copy of require\('\.\.\/services\/teamNoticeCopiesService'\)\.noticeCopyPhones\(\)\)/, 'a new agent approved: told it waits, and when it goes');
});

test('notices, not powers: a number saved for the notices is not an owner number', () => {
  const aiCeo = require('../services/aiCeoControlService');
  withEnv({ AI_CEO_OWNER_PHONES: OWNER, AI_CEO_OWNER_PHONE: null }, () => {
    withCopies([STAFF], () => {
      assert.strictEqual(aiCeo.isAiCeoOwnerPhone('+447000000302'), false);
      assert.strictEqual(aiCeo.isAiCeoOwnerPhone(OWNER), true);
    });
  });
});

test('saved in King like the Agent 007 list: checked, kept, and read back whenever the settings are', async () => {
  const billing = require('../services/billingOpsService');
  const writes = [];
  const db = {
    query: async (sql, params = []) => {
      writes.push({ sql: String(sql), params });
      if (/SELECT key, value FROM billing_settings/.test(String(sql))) return { rows: [{ key: 'notice_copies', value: [{ name: 'Test Staff', phone: '447000000302' }] }] };
      return { rows: [], rowCount: 1 };
    }
  };
  await assert.rejects(() => billing.setSetting(db, 'notice_copies', [{ name: 'Only A Name' }], 'admin'), /each person needs a name and a WhatsApp number/);
  await billing.setSetting(db, 'notice_copies', [STAFF], 'admin');
  const saved = writes.find((w) => /INSERT INTO billing_settings/.test(w.sql));
  assert.deepStrictEqual(JSON.parse(saved.params[1]), [{ name: 'Test Staff', phone: '447000000302' }]);
  assert.deepStrictEqual(copies.noticeCopyPhones(), ['+447000000302'], 'kept at once');
  copies.rememberNoticeCopies([]);
  await billing.getSettings(db, { fresh: true });
  assert.deepStrictEqual(copies.noticeCopyPhones(), ['+447000000302'], 'and read back with the settings');
  copies.rememberNoticeCopies([]);
  assert.match(read('services/leadDeskService.js'), /loadNoticeCopies\(db\)\.catch\(\(\) => null\);\n\s+return tickLeadDesk\(db\);/, 'read again at every lead desk tick');
});
