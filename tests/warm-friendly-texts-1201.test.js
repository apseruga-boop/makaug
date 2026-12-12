'use strict';
// Arthur, 1 Dec 2026: every pre-written message warm, kind and friendly; always greet and ask how they are.
const test = require('node:test');
const assert = require('node:assert/strict');
const scripts = require('../services/callingScripts');
const routes = require('../services/callingRoutes');
const { copyTexts, LANGS } = require('../services/owesMoneyPage');
const notices = require('../services/staffNotices');

const HOW_EN = /how are you doing\? (I )?hope you're well!/i;

test('after-call templates and SMS texts greet and ask how they are, and keep the facts', () => {
  for (const [k, t] of Object.entries(scripts.TEMPLATES)) {
    assert.match(t, /^Hi \{name\}, how are you doing\? Hope you're well!/, k);
    assert.match(t, /makaug\.com/, k);
    assert.match(t, /27248497/, k);
  }
  for (const t of scripts.SMS_TEXTS) {
    assert.match(t.text, HOW_EN, t.key);
    if (t.text_lg) assert.match(t.text_lg, /oli otya\? Nsuubira oli bulungi!/i, t.key);
  }
  for (const r of scripts.suggestReplies('hi price pay list agent call')) assert.match(r, HOW_EN);
  assert.match(scripts.suggestReplies('xyz')[0], HOW_EN);
});

test('call scripts open warmly in English and Luganda', () => {
  for (const [k, v] of Object.entries(scripts.VARIANTS)) {
    assert.match(v.en[0][1], HOW_EN, `${k} en`);
    assert.match(v.lg[0][1], /oli otya\? Nsuubira oli bulungi!/, `${k} lg`);
  }
  const src = require('node:fs').readFileSync(require.resolve('../services/callingRoutes'), 'utf8');
  // Payments and Retention keep this opener; New agents opens with script v2's (12 Dec 2026) warmer "good moment?" line.
  assert.equal((src.match(/say: '\{greeting\} \{name\}, how are you doing\? I hope you\\'re well!/g) || []).length, 2);
  assert.match(routes.ROUTES.new_agents.nodes.open.say, /How are you doing today\? I hope you and the family are well\./);
  assert.ok(routes);
});

test('Owes us money copy text: warm greeting in all 9 languages, facts kept', () => {
  const greet = { en: /how are you doing\? Hope you're well!/, lg: /Oli otya .*\? Nsuubira oli bulungi!/, sm: /Oli otya .*\? Nsuubira oli bulungi!/, sw: /hujambo\?/, ac: /Itye nining/, ny: /ori ota\?/, rn: /ori ota\?/, am: /እንደምን ነዎት\?/, ar: /كيف حالك؟/ };
  for (const purpose of ['agent_subscription', 'listing_fee']) {
    const t = copyTexts({ name: 'Grace Nakato', amountUgx: 50000, payUrl: 'https://makaug.com/pay/MKTEST01', purpose });
    for (const lang of LANGS) {
      assert.match(t[lang], greet[lang], `${purpose} ${lang}`);
      assert.match(t[lang], /Grace/);
      assert.match(t[lang], /UGX 50,000/);
      assert.match(t[lang], /https:\/\/makaug\.com\/pay\/MKTEST01/);
    }
  }
});

test('pace banner: zero calls gets an encouraging, kind version', () => {
  const t = notices.paceText('Ronald', 0, { target: 30, label: '11am' });
  assert.match(t, /^Hi Ronald, how are you doing\? Hope you're well!/);
  assert.match(t, /no calls logged yet today, and that's okay!/);
});
