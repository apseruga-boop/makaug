'use strict';
// Stage B: King Owes us money page, copy text in every site language,
// click-to-chat on the staff phone, 7-day call-first flag, Super Admin route.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const {
  LANGS, originOf, copyTexts, chatUrl, callFirst, redactPhones, itemState, enrich
} = require('../services/owesMoneyPage');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('copy text exists in every site language and never includes a phone number', () => {
  assert.deepEqual(LANGS, ['en', 'lg', 'sw', 'ac', 'ny', 'rn', 'sm', 'am', 'ar']);
  const agent = copyTexts({
    name: 'Ronald Kasule',
    amountUgx: 50000,
    payUrl: 'https://makaug.com/pay/MKTEST01',
    purpose: 'agent_subscription'
  });
  const listing = copyTexts({
    name: 'Ssekubunga Richard',
    amountUgx: 20000,
    payUrl: 'https://makaug.com/pay/MKADMWCZ',
    purpose: 'listing_fee'
  });
  for (const lang of LANGS) {
    assert.ok(agent[lang] && listing[lang], lang);
    assert.match(agent[lang], /Ronald/);
    assert.match(agent[lang], /UGX 50,000/);
    assert.match(agent[lang], /https:\/\/makaug.com\/pay\/MKTEST01/);
    assert.match(listing[lang], /Ssekubunga|Richard/);
    assert.match(listing[lang], /UGX 20,000/);
    assert.doesNotMatch(agent[lang] + listing[lang], /\+256|\b07\d{8}\b|\b256\d{9}\b/);
  }
  assert.match(agent.en, /monthly fee/);
  assert.match(listing.en, /listing fee/);
});

test('origin labels distinguish self-posted, staff-entered and found-online', () => {
  assert.equal(originOf({ listed_via: 'website', source: 'website' }).kind, 'website');
  assert.equal(originOf({ listed_via: 'website', source: 'website' }).label, 'Self-posted on the website');
  assert.equal(originOf({ listed_via: 'found_online', source: 'found_online_property_source_v1' }).kind, 'found_online');
  assert.equal(originOf({ listed_via: 'whatsapp', source: 'whatsapp_employee_intake' }).kind, 'staff');
  assert.match(originOf({ listed_via: 'whatsapp' }).label, /staff/i);
  assert.equal(originOf({ listed_via: 'broker_dashboard' }).kind, 'staff');
  assert.equal(originOf({ listed_via: 'admin_direct_agent_onboarding' }).kind, 'staff');
});

test('call-first is on when there is no inbound WhatsApp in 7 days', () => {
  const now = Date.parse('2026-11-30T15:00:00Z');
  assert.equal(callFirst(null, now), true);
  assert.equal(callFirst('', now), true);
  assert.equal(callFirst('2026-11-20T12:00:00Z', now), true);
  assert.equal(callFirst('2026-11-24T12:00:00Z', now), false);
  assert.equal(callFirst('2026-11-30T10:00:00Z', now), false);
});

test('click-to-chat builds wa.me on the staff phone and stays off when we must call first', () => {
  const url = chatUrl('+256700123456', 'Hi there, this is makaug.');
  assert.match(url, /^https:\/\/wa\.me\/256700123456\?text=/);
  assert.doesNotMatch(url, /\+/);
  assert.equal(chatUrl('', 'Hi'), null);
  assert.equal(chatUrl('not-a-number', 'Hi'), null);
});

test('message previews redact phone numbers', () => {
  assert.equal(redactPhones('Pay to 0700123456 or +256700123456 please'), 'Pay to ••• or ••• please');
});

test('item state follows pay-link ready, asked, chased', () => {
  assert.equal(itemState({ never_sent: true }), 'pay_link_ready');
  assert.equal(itemState({ sent_at: '2026-10-16T07:00:00Z' }), 'asked');
  assert.equal(itemState({ sent_at: '2026-10-16T07:00:00Z', last_chase: { at: '2026-11-23T06:34:00Z', by: 'ronald' } }), 'chased');
});

test('enrich drops Fortune, adds copy text, and hides chat when call-first is on', async () => {
  const out = await enrich({
    total_ugx: 70000,
    items: [
      { name: 'Fortune', pay_code: 'MKHIDE1', owed_ugx: 50000, purpose: 'agent_subscription', pay_url: 'https://makaug.com/pay/MKHIDE1', dial: '+256700000001', phone: '•••001' },
      { name: 'Jane Owner', pay_code: 'MKSHOW1', owed_ugx: 20000, purpose: 'listing_fee', pay_url: 'https://makaug.com/pay/MKSHOW1', dial: '+256700000002', phone: '•••002', sent_at: '2026-10-16T07:00:00Z' }
    ]
  }, { now: Date.parse('2026-11-30T15:00:00Z'), query: async () => [] });
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].name, 'Jane Owner');
  assert.equal(out.items[0].call_first, true);
  assert.equal(out.items[0].chat_url, null);
  assert.ok(out.items[0].copy_texts.en.includes('MKSHOW1'));
  assert.ok(out.items[0].copy_texts.lg);
  assert.equal(out.items[0].state, 'asked');
  assert.ok(Array.isArray(out.languages) && out.languages.length === 9);
  assert.ok(out.morning && Array.isArray(out.morning.groups));
});

test('the new service is read-only and never touches WhatsApp send code', () => {
  const src = read('services/owesMoneyPage.js');
  assert.doesNotMatch(src, /\b(INSERT|UPDATE|DELETE)\b/i);
  const wa = read('routes/whatsapp.js');
  // Control: we did not edit the WhatsApp router in this change.
  assert.ok(wa.length > 100);
  const deskRoute = read('routes/staffDesk.js');
  assert.match(deskRoute, /owesMoney\.enrich\(await pipe\.owes/);
  assert.doesNotMatch(deskRoute, /require\('\.\.\/routes\/whatsapp'\)/);
});

test('King has an Owes us money sidebar item and a staff desk shortcut', () => {
  const desk = read('assets/king-desk.js');
  const app = read('assets/makaug-app.js');
  const html = read('index.html');
  const sd = read('assets/staff-desk.js');
  assert.match(desk, /\['k-owes', '💸', 'Owes us money'/);
  assert.match(desk, /Open staff desk/);
  assert.match(desk, /\/staff-dashboard#sd=owes/);
  assert.match(desk, /function loadOwesMoney/);
  assert.match(desk, /Call first, ask them to message Hi/);
  assert.match(desk, /Copy text/);
  assert.match(desk, /Click to chat/);
  assert.match(desk, /The system never sends WhatsApp/);
  assert.match(app, /"k-owes"/);
  assert.match(html, /data-admin-tab-panel="k-owes"/);
  assert.match(html, /king-desk\.js\?v=20261205-recordpay1/);
  assert.match(html, /staff-desk\.js\?v=2026\d{4}-[a-z0-9]+/);
  assert.match(sd, /data-sd-copy-text/);
  assert.match(sd, /data-sd-call-first/);
  assert.match(sd, /data-sd-owes-chat/);
  assert.match(sd, /Call first, ask them to message Hi/);
  assert.match(sd, /the system never sends/i);
  // Click-to-chat uses the API chat_url; the staff desk source must not invent a send.
  assert.doesNotMatch(sd, /Share on WhatsApp|send the film/i);
  assert.doesNotMatch(read('services/staffPipeline.js'), /wa\.me/);
});
