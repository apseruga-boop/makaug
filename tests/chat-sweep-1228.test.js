'use strict';

/**
 * 28 Dec 2026: what the last day of WhatsApp taught.
 *
 * Two people waited hours for a person while the team notes reached one
 * member of staff; a renter's "under 400" was read as USh 400; an advert
 * written on a picture was "not understood"; land in four sizes went live at
 * the first plot's price "an acre"; an island was placed in "Towards"; a
 * block in Seeta went live in Jinja City; a sale advert's expected rent made
 * it "for sale or rent"; somebody we rang about posting was told we would
 * ring back; a furnished request was offered an unfurnished flat; and a
 * "your property is live" went out after 22:00.
 *
 * Every name and number here is made up.
 */
process.env.NODE_ENV = 'test';

const test = require('node:test');
const { mock } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../config/database');
const t = require('../routes/whatsapp').__test;
const desk = require('../services/leadDeskService');
const moderation = require('../services/listingModerationService');

const source = fs.readFileSync(path.join(__dirname, '../routes/whatsapp.js'), 'utf8');

async function withEnv(patch, fn) {
  const saved = {};
  for (const key of Object.keys(patch)) {
    saved[key] = process.env[key];
    if (patch[key] === undefined) delete process.env[key];
    else process.env[key] = patch[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

function runtimeDb() {
  const sessions = new Map();
  const controls = [];
  async function query(sql, params = []) {
    const text = String(sql);
    if (/SELECT \* FROM whatsapp_sessions WHERE phone = \$1/i.test(text)) {
      const session = sessions.get(params[0]);
      return { rows: session ? [session] : [] };
    }
    if (/INSERT INTO whatsapp_sessions/i.test(text)) {
      const session = { phone: params[0], current_step: 'greeting', language: 'en', listing_draft: {}, session_data: {} };
      sessions.set(params[0], session);
      return { rows: [session] };
    }
    if (/UPDATE whatsapp_sessions\s+SET session_data = session_data \|\| \$1::jsonb/i.test(text)) {
      const session = sessions.get(params[1]);
      if (session) session.session_data = { ...(session.session_data || {}), ...JSON.parse(params[0]) };
      return { rows: [] };
    }
    const update = text.match(/^UPDATE whatsapp_sessions SET (.*), last_message_at = NOW\(\) WHERE phone = \$1/s);
    if (update) {
      const session = sessions.get(params[0]);
      if (session) update[1].split(',').map((part) => part.trim().split(/\s*=\s*\$/)).forEach(([key, index]) => { session[key] = params[Number(index) - 1]; });
      return { rows: [] };
    }
    if (/whatsapp_conversation/i.test(text) && /needs_human/.test(JSON.stringify(params || []))) controls.push(params);
    return { rows: [] };
  }
  return { sessions, controls, query };
}

async function withRuntimeDb(fn) {
  const fake = runtimeDb();
  const saved = { query: db.query, getClient: db.getClient };
  db.query = fake.query;
  db.getClient = async () => ({ query: fake.query, release() {} });
  try {
    return await fn(fake);
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
}

// ------------------------------------------------ (1) every hand-off, to everyone

test('every hand-off reaches Arthur, Ronald and the Agent 007 staff, not only "talk to a person"', async () => {
  for (const alert of ['website ${button.route} alert', 'not-understood-twice alert', 'advertising question alert', 'call request alert',
    'returned-call alert', 'customer-gave-up alert', 'unclear voice note alert', 'needs-a-person alert']) {
    const at = source.indexOf(`deferWhatsappWork(${alert.includes('$') ? '`' : "'"}${alert}`);
    assert.ok(at > 0, `${alert} is there`);
    const call = source.slice(at, source.indexOf('}));', at));
    assert.match(call, /extraRecipients: needsPersonRecipients\(/, `${alert} goes to the whole team`);
  }
  await withEnv({ AGENT_JOIN_ALERT_WHATSAPP: undefined, AGENT_HELP_CONTACT_PHONE: '+256700000189' }, () => {
    const list = t.needsPersonRecipients(['256700000555']);
    assert.ok(list.some((n) => String(n).endsWith('700000189')), 'Ronald');
    assert.ok(list.some((n) => String(n).endsWith('700000555')), 'and whoever else was named');
  });
});

// ------------------------------------------- (2) the team asked before they go quiet

test('two days before a team member\'s notes would stop, they are asked once to reply "hi"', async () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const lastWrote = {
    '256700000403': new Date('2026-12-22T14:11:00Z'), // ends 29 Dec: asked
    '256700000202': new Date('2026-12-27T09:00:00Z'), // ends 3 Jan: not yet
    '256700000189': new Date('2026-12-19T09:00:00Z') // already quiet: not reachable
  };
  const marked = new Set();
  const fakeDb = {
    query: async (sql, params = []) => {
      if (/team_window_nudged_for/.test(String(sql))) {
        const key = `${params[0]}:${params[1]}`;
        if (marked.has(key)) return { rows: [] };
        marked.add(key);
        return { rows: [{ phone: params[0] }] };
      }
      return { rows: [] };
    }
  };
  const sent = [];
  const deliver = async (m) => { sent.push(m); return { status: 'queued' }; };
  const bridge = { onlyToPeopleWhoWrote: () => true, wroteWithinDays: () => 7 };
  const options = { bridge, deliver, now, lastWrote: async (digits) => lastWrote[digits] || null };
  const first = await desk.nudgeTeamMembersBeforeTheyGoQuiet(fakeDb, ['+256700000403', '256700000202', '256700000189'], options);
  assert.deepStrictEqual(first, { nudged: 1 });
  assert.deepStrictEqual(sent.map((m) => m.to), ['256700000403']);
  assert.strictEqual(sent[0].kind, 'team_member_window_nudge');
  assert.match(sent[0].body, /please reply \*hi\* to this message/);
  assert.match(sent[0].body, /your 7 days end on Tue 29 Dec/);
  const again = await desk.nudgeTeamMembersBeforeTheyGoQuiet(fakeDb, ['+256700000403'], options);
  assert.deepStrictEqual(again, { nudged: 0 }, 'not again for the same message of theirs');
  assert.deepStrictEqual(await desk.nudgeTeamMembersBeforeTheyGoQuiet(fakeDb, ['+256700000403'], { ...options, bridge: { ...bridge, onlyToPeopleWhoWrote: () => false } }), { skipped: 'rule_off' });
  assert.match(fs.readFileSync(path.join(__dirname, '../services/leadDeskService.js'), 'utf8'),
    /if \(type !== 'team_member_window_nudge'\) \{\n\s+await nudgeTeamMembersBeforeTheyGoQuiet\(db, recipients\)/, 'asked whenever the team is written to');
});

// --------------------------------------------- (3) "under 400" for a home to rent

test('"1 bedroom house in kisaasi, kyanja under 400" is a rent of up to USh 400,000 a month', async () => {
  const scaled = t.budgetInFullShillings({ maxBudgetUgx: 400, bedsMin: 1, propertyType: 'house', searchType: 'any' });
  assert.strictEqual(scaled.maxBudgetUgx, 400000);
  assert.strictEqual(scaled.searchType, 'rent');
  assert.strictEqual(scaled.budgetPeriod, 'month');
  assert.strictEqual(t.budgetInFullShillings({ maxBudgetUgx: 300, propertyType: 'apartment', searchType: 'any' }).maxBudgetUgx, 300000, 'a flat');
  assert.strictEqual(t.budgetInFullShillings({ maxBudgetUgx: 400, propertyType: 'land', searchType: 'any' }).maxBudgetUgx, 400, 'land is not a rent');
  assert.strictEqual(t.budgetInFullShillings({ maxBudgetUgx: 900, bedsMin: 5, propertyType: 'house', searchType: 'any' }).maxBudgetUgx, 900, 'a big house is left alone');
  assert.strictEqual(t.budgetInFullShillings({ maxBudgetUgx: 400, bedsMin: 3, propertyType: 'house', searchType: 'sale' }).maxBudgetUgx, 400000000, 'a purchase is in millions, as before');

  const searches = [];
  const query = async (sql, params = []) => {
    if (/FROM properties p/i.test(String(sql)) && /^\s*SELECT/i.test(String(sql))) searches.push(params);
    return { rows: [], rowCount: 0 };
  };
  const saved = { query: db.query, getClient: db.getClient };
  db.query = query;
  db.getClient = async () => ({ query, release: () => {} });
  try {
    const reply = await t.processMessage('256700000276', '1 bedroom house in kisaasi, kyanja under 400', null, null, {
      session: { phone: '256700000276', current_step: 'main_menu', language: 'en', listing_draft: {}, session_data: {}, last_message_at: new Date(Date.now() - 60 * 1000).toISOString() },
      language: 'en'
    });
    const flat = searches.map((params) => JSON.stringify(params)).join('\n');
    assert.match(flat, /400000/, 'searched with the budget in shillings');
    assert.doesNotMatch(String(reply?.message || ''), /× your budget|1000×/);
  } finally {
    db.query = saved.query;
    db.getClient = saved.getClient;
  }
});

// ---------------------------------------- (4) an advert written on a picture

const POSTER = '1 ACRE FOR SALE\nMukono, Namuzikiza, Mubanda Village\nTitled\nLake View\nSize: 1 Acre\nPRICE: 250 MILLION';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(4000, 7)]);

test('a captionless picture that is an advert is read with its words as the caption', async () => {
  t.pictureWordsReadAt.clear();
  await withRuntimeDb(async () => {
    const ocr = { readPosterWords: async () => ({ text: POSTER, readings: [POSTER] }) };
    const advert = await t.captionFromAdvertPicture({
      phone: '256700000961', session: { current_step: 'main_menu', session_data: {} }, step: 'main_menu',
      mediaType: 'image/jpeg', mediaUrl: 'https://bridge.example.test/media/advert.jpg',
      deps: { ocr, fetchBytes: async () => JPEG }
    });
    assert.ok(advert, 'read');
    assert.strictEqual(advert.source, 'picture_words');
    assert.strictEqual(advert.facts.listingType, 'land');
    assert.strictEqual(Number(advert.facts.price), 250000000);
    assert.strictEqual(advert.facts.locationPatch.district, 'Mukono');
    // The next picture straight after is the rest of an album.
    const next = await t.captionFromAdvertPicture({
      phone: '256700000961', session: { current_step: 'main_menu', session_data: {} }, step: 'main_menu',
      mediaType: 'image/jpeg', mediaUrl: 'https://bridge.example.test/media/advert2.jpg',
      deps: { ocr, fetchBytes: async () => JPEG }
    });
    assert.strictEqual(next, null);
    t.pictureWordsReadAt.clear();
    // A photo of a house with no advert on it, a photo asked for a profile, and a file that is not a picture: nothing.
    assert.strictEqual(await t.captionFromAdvertPicture({
      phone: '256700000962', session: { session_data: {} }, mediaType: 'image/jpeg', mediaUrl: 'https://bridge.example.test/m.jpg',
      deps: { ocr: { readPosterWords: async () => ({ text: 'WELCOME HOME', readings: ['WELCOME HOME'] }) }, fetchBytes: async () => JPEG }
    }), null);
    assert.strictEqual(await t.captionFromAdvertPicture({
      phone: '256700000963', session: { session_data: { awaiting_profile_photo: true } }, mediaType: 'image/jpeg', mediaUrl: 'https://bridge.example.test/m.jpg',
      deps: { ocr, fetchBytes: async () => JPEG }
    }), null);
    assert.strictEqual(await t.captionFromAdvertPicture({
      phone: '256700000964', session: { session_data: {} }, mediaType: 'image/jpeg', mediaUrl: 'https://bridge.example.test/m.jpg',
      deps: { ocr, fetchBytes: async () => Buffer.from('not a picture at all, just words') }
    }), null);
  });
  assert.match(source, /if \(!effectiveBody && !posterAdvert && !isAudioNote && effectiveMediaUrl && \/\^image\(\\\/\|\$\)\/\.test\(normalizedMediaType\)\) \{\n\s+posterAdvert = await captionFromAdvertPicture\(/);
  assert.match(source, /effectiveBodySource: posterAdvert\.source \|\| 'video_first_frame'/);
});

test('as it came in: a newcomer\'s advert picture with no caption is taken as a property they are selling', async () => {
  t.pictureWordsReadAt.clear();
  const ocrModule = require('../services/videoCaptionOcrService');
  const savedRead = ocrModule.readPosterWords;
  const savedFetch = global.fetch;
  ocrModule.readPosterWords = async () => ({ text: POSTER, readings: [POSTER] });
  global.fetch = async () => ({ ok: true, status: 200, headers: new Map([['content-type', 'image/jpeg']]), arrayBuffer: async () => JPEG.buffer.slice(JPEG.byteOffset, JPEG.byteOffset + JPEG.length) });
  try {
    await withRuntimeDb(async () => {
      const result = await t.processInboundRuntime({
        phone: '+256700000965', body: '', mediaUrl: 'https://bridge.example.test/media/advert.jpg', mediaType: 'image/jpeg',
        provider: 'whatsapp_web', metadata: { contact_name: 'Testa' }
      });
      assert.doesNotMatch(String(result.message || ''), /did not understand/i);
      assert.match(String(result.message || ''), /That looks like a property you are selling/);
      assert.match(String(result.message || ''), /250/);
    });
  } finally {
    ocrModule.readPosterWords = savedRead;
    global.fetch = savedFetch;
    t.pictureWordsReadAt.clear();
  }
});

// ------------------------------------------------- (5) land in several sizes

const GARUGA = 'hill lake view land in garuga for sale in different sizes ranging from 100x100 at 320m ugs,100x50 at 160m ugs,half acer 520m ugs its around off of 4 acers each at 900m ugs.with private mailo title.';

test('land in several sizes is priced from the lowest plot, never at the first plot\'s price "an acre"', () => {
  const facts = t.employeePropertyFacts(GARUGA, {});
  assert.strictEqual(facts.price, 160000000);
  assert.strictEqual(facts.pricePeriod, 'once');
  assert.strictEqual(facts.perUnitPrice, null);
  assert.deepStrictEqual(facts.landSizes.sizes.map((s) => [s.label, s.price, s.perAcre]), [
    ['100 by 100 ft', 320000000, false],
    ['100 by 50 ft', 160000000, false],
    ['half an acre', 520000000, false],
    ['4 acres', 900000000, true]
  ]);
  const lines = t.agentPropertyDetailLines(facts, GARUGA).join('\n');
  assert.match(lines, /💰 from UGX 160,000,000/);
  assert.match(lines, /📐 100 by 100 ft: UGX 320,000,000 · 100 by 50 ft: UGX 160,000,000 · half an acre: UGX 520,000,000 · 4 acres: UGX 900,000,000 an acre/);
  assert.doesNotMatch(lines, /320,000,000 an acre/);
  assert.strictEqual(t.ownerForwardListingTitle({ listingType: 'land', area: 'Garuga', landSizes: facts.landSizes }), 'Land for sale in Garuga, from UGX 160M');
  // One size, one price: as before.
  const acres = t.employeePropertyFacts('20 acres kayunga kitwe each at 8.5m', {});
  assert.strictEqual(acres.price, 8500000);
  assert.strictEqual(acres.pricePeriod, 'acre');
  assert.strictEqual(acres.landSizes, null);
  assert.strictEqual(t.employeePropertyFacts('Plot for sale in Kira 50x100 at 85m', {}).landSizes, null);
  // Every size priced by the acre is priced by the acre.
  const both = t.advertLandSizes('land in Kayunga, 3 acres each at 50m, 5 acres each at 45m');
  assert.strictEqual(both.lowest, 45000000);
  assert.strictEqual(both.perAcreOnly, true);
});

// ------------------------------------------------------------- (6) places

test('"towards" is never a place, "#seeta_Town" is Seeta, and a "Location:" line is where it is', () => {
  const seeta = t.employeePropertyFacts('Rental apartment Block on sale l! Location; #seeta_Town Jinja RD Jinja city #6units of #2bedrooms #2bathrooms #15decimals, ready private Milo land title on table Making #3.9m ugx pwe month All fully occupied Selling at 420m ugx', {});
  assert.strictEqual(seeta.locationPatch.area, 'Seeta');
  assert.strictEqual(seeta.locationPatch.district, 'Mukono');
  const island = t.employeePropertyFacts('An island seated on 10 acers lake victoria towards Mukono with clear paper work on sale at afriendly figure with all structures at 1.5m usd.', {});
  assert.notStrictEqual(String(island.locationPatch.area || '').toLowerCase(), 'towards');
  assert.notStrictEqual(String(island.locationPatch.area || '').toLowerCase(), 'afriendly');
  assert.strictEqual(island.locationPatch.district, 'Mukono');
  assert.deepStrictEqual(t.employeePropertyMissing(island), ['which area of Mukono it is in'], 'the island\'s area is asked for');
  const mulawa = t.employeePropertyFacts('House for sale in Kira, Location: Kira Mulawa, 4 bedrooms, 650m', {});
  assert.strictEqual(mulawa.locationPatch.district, 'Wakiso');
});

// ------------------------------------------------- (7) expected rent is income

test('"with expected rent of 15m per month" in an advert selling a building does not make it "for sale or rent"', () => {
  const caption = 'A shell commercial building project for sale in Bunga - Gaba road.. Kampala city * 10 units, 5 shops, 5 double rooms, with expected rent of 15m per month, private milo land title on table! 11 decimals plot size Price is ugx. 500m';
  const lines = t.agentPropertyDetailLines(t.employeePropertyFacts(caption, {}), caption).join('\n');
  assert.match(lines, /· for sale\n/);
  assert.doesNotMatch(lines, /for sale or rent/);
  assert.match(lines, /UGX 500,000,000/);
  const lets = 'Commercial building for sale or rent in Bunga, 500m or 5m a month';
  assert.match(t.agentPropertyDetailLines(t.employeePropertyFacts(lets, {}), lets).join('\n'), /for sale or rent/, 'one that is let as well still says so');
});

// ------------------------------------- (8) somebody we rang about posting

test('somebody we rang about posting is asked for their properties, by the name they give, and the assistant stays on', async () => {
  assert.strictEqual(t.nameInReturnedCall('Hello good morning  its me Kato whom you earlier called for real estate postings.'), 'Kato');
  assert.strictEqual(t.nameInReturnedCall('this is the agent you called'), '');
  await withRuntimeDb(async (fake) => {
    const result = await t.processInboundRuntime({
      phone: '+256700000452', body: 'Hello good morning  its me Kato whom you earlier called for real estate postings.',
      provider: 'whatsapp_web', metadata: { contact_name: 'Testa Realtors' }
    });
    assert.match(String(result.message || ''), /^👋 Hello Kato, thank you for getting back to us 🙏 Please send your properties here/);
    assert.doesNotMatch(String(result.message || ''), /they'll call you back/);
    assert.strictEqual(fake.controls.length, 0, 'the chat does not wait for a person');
  });
  await withRuntimeDb(async () => {
    const result = await t.processInboundRuntime({ phone: '+256700000453', body: 'Hello, you called me yesterday', provider: 'whatsapp_web', metadata: {} });
    assert.match(String(result.message || ''), /Someone from our team called you/, 'a returned call about something else is as before');
  });
  assert.match(fs.readFileSync(path.join(__dirname, '../services/leadDeskService.js'), 'utf8'), /'The assistant is still answering them\.'/);
});

// --------------------------------------------- (9) furnished means furnished

test('a furnished request is matched only with places that say they are furnished', () => {
  const lead = { want: 'rent', area: 'Kira', budget: 1000000, bedrooms: 2, message: 'Fully furnished 2 bedroom for a month near Ntinda, Kyanja or Kira, about 1m', asked_at: '2026-12-25T10:00:00Z' };
  const flat = { status: 'approved', listing_type: 'rent', area: 'Kira', district: 'Wakiso', price: 650000, price_currency: 'UGX', price_period: 'month', bedrooms: 2, title: '2-bedroom apartment for rent in Kira', description: 'Newly built 2-bedroom, 2-toilet apartment for rent in Kira.' };
  assert.strictEqual(desk.scoreLeadListingMatch(lead, flat), null);
  assert.ok(desk.scoreLeadListingMatch(lead, { ...flat, title: 'Fully furnished 2-bedroom apartment for rent in Kira' }));
  assert.strictEqual(desk.scoreLeadListingMatch(lead, { ...flat, description: 'Spacious, unfurnished' }), null);
  assert.ok(desk.scoreLeadListingMatch({ ...lead, message: '2 bedroom in Kira about 1m' }, flat), 'no furnished asked: as before');
});

// ------------------------------------------ (10) no "your property is live" at night

test('a go-live notice approved between 22:00 and 07:00 in Kampala goes at 07:00', async () => {
  const on = { LISTING_NOTICE_QUIET_HOURS: 'on' };
  assert.strictEqual(moderation.kampalaMorningIfNight(new Date('2026-12-27T19:16:00Z'), on).toISOString(), '2026-12-28T04:00:00.000Z');
  assert.strictEqual(moderation.kampalaMorningIfNight(new Date('2026-12-28T02:30:00Z'), on).toISOString(), '2026-12-28T04:00:00.000Z');
  assert.strictEqual(moderation.kampalaMorningIfNight(new Date('2026-12-28T04:00:00Z'), on), null);
  assert.strictEqual(moderation.kampalaMorningIfNight(new Date('2026-12-28T18:59:00Z'), on), null);
  assert.strictEqual(moderation.kampalaMorningIfNight(new Date('2026-12-27T19:16:00Z'), { LISTING_NOTICE_QUIET_HOURS: 'off' }), null);

  const bridge = require('../services/whatsappWebBridgeService');
  const saved = { mode: bridge.getWhatsappDeliveryMode, queue: bridge.queueWhatsappWebBridgeMessage };
  const queued = [];
  bridge.getWhatsappDeliveryMode = () => 'web_bridge';
  bridge.queueWhatsappWebBridgeMessage = async (args) => { queued.push(args); return { id: `q${queued.length}` }; };
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-27T19:16:00Z') });
  try {
    await withEnv(on, async () => {
      const live = await moderation.deliverListingWhatsapp({ to: '+256700000644', body: '🎉 Your property is live on makaug.com', kind: 'status_approved', listingId: '00000000-0000-4000-8000-000000000001' });
      assert.strictEqual(live.held_until, '2026-12-28T04:00:00.000Z');
      await moderation.deliverListingWhatsapp({ to: '+256700000644', body: 'makaug listing update: Hidden', kind: 'status_hidden', listingId: '00000000-0000-4000-8000-000000000001' });
    });
  } finally {
    mock.timers.reset();
    bridge.getWhatsappDeliveryMode = saved.mode;
    bridge.queueWhatsappWebBridgeMessage = saved.queue;
  }
  assert.strictEqual(queued[0].sendAt, '2026-12-28T04:00:00.000Z');
  assert.strictEqual(queued[0].metadata.held_for_kampala_morning, true);
  assert.strictEqual(queued[1].sendAt, undefined, 'only "your property is live" waits');
});
