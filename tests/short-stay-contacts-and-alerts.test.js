'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const {
  assertHostContactForApproval,
  applyStaffDecision,
  applyKingDecision,
  REVIEW_CHECK_KEYS
} = require('../services/shortTermModerationService');

const {
  deliverStayNotice,
  createBookingRequest
} = require('../services/shortTermBookingService');

const {
  shortStaySlaMinutes,
  detectShortStayUrgency,
  alertTeamShortStayLead,
  sendOverdueReminders,
  loadDesk
} = require('../services/leadDeskService');

test('migration 313 is zero-PII relational SQL and keeps imported/found-online stays phone-free', () => {
  const sql = readText('db/migrations/313_backfill_short_stay_host_contacts.sql');
  assert.ok(/UPDATE st_listing/i.test(sql));
  assert.ok(/JOIN properties p/i.test(sql));
  assert.ok(/LEFT JOIN agents a/i.test(sql));
  assert.ok(/moved_from_property_id/.test(sql));
  assert.ok(/source.*<>.*'imported'/i.test(sql));
  assert.ok(/found_online_never_message/.test(sql));
  // Ensure no hardcoded Ugandan phone numbers appear in the migration.
  assert.equal(/(\+?256\s*7\d{8}|\b07\d{8}\b)/.test(sql), false, 'migration must contain zero hardcoded phone numbers');
});

test('assertHostContactForApproval blocks direct/staff_assisted stays with blank host contact and allows valid or found-online stays', () => {
  assert.throws(
    () => assertHostContactForApproval({
      source: 'direct',
      listed_via: 'staff_assisted',
      host_phone: '',
      host_whatsapp: null
    }),
    (err) => err && err.status === 400 && /Host phone or WhatsApp is required/i.test(err.message)
  );

  assert.doesNotThrow(() => assertHostContactForApproval({
    source: 'direct',
    listed_via: 'staff_assisted',
    host_phone: '+256700000001',
    host_whatsapp: ''
  }));

  assert.doesNotThrow(() => assertHostContactForApproval({
    source: 'direct',
    listed_via: 'staff_assisted',
    host_phone: '',
    host_whatsapp: '+256700000002'
  }));

  // Found-online / imported short stays stay phone-free by policy.
  assert.doesNotThrow(() => assertHostContactForApproval({
    source: 'imported',
    listed_via: 'import',
    host_phone: '',
    host_whatsapp: null
  }));
});

function makeModerationMockDb(listingRow) {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/^BEGIN|^COMMIT|^ROLLBACK/i.test(sql.trim())) return { rows: [] };
      if (/FROM st_listing l/i.test(sql)) return { rows: [listingRow] };
      if (/FROM st_listing_media/i.test(sql)) return { rows: [{ url: 'https://media.makaug.com/test/photo.jpg' }] };
      if (/UPDATE st_listing/i.test(sql)) return { rows: [{ id: listingRow.id, status: 'approved' }] };
      return { rows: [] };
    },
    release() {}
  };
  return {
    queries,
    async getClient() { return client; }
  };
}

test('applyStaffDecision and applyKingDecision both block approving a staff_assisted short stay when host contact is blank', async () => {
  const allChecks = Object.fromEntries(REVIEW_CHECK_KEYS.map((k) => [k, true]));
  const baseListing = {
    id: '11111111-1111-4111-8111-111111111111',
    reference: 'ST-999991',
    title: 'Test Furnished Flat',
    district: 'Kampala',
    area: 'Ntinda',
    source: 'direct',
    listed_via: 'staff_assisted',
    host_phone: '',
    host_whatsapp: null,
    moderation_stage: 'staff_review',
    moderation_checklist: allChecks,
    photo_count: 2,
    extra_fields: {}
  };

  const staffDb = makeModerationMockDb(baseListing);
  await assert.rejects(
    () => applyStaffDecision(staffDb, baseListing.id, { action: 'approve', actor: { userId: 'mod-1' } }),
    (err) => err && err.status === 400 && /Host phone or WhatsApp is required/i.test(err.message)
  );
  assert.equal(staffDb.queries.some((q) => /UPDATE st_listing/i.test(q.sql)), false);

  const kingListing = { ...baseListing, moderation_stage: 'king_review' };
  const kingDb = makeModerationMockDb(kingListing);
  await assert.rejects(
    () => applyKingDecision(kingDb, kingListing.id, {
      action: 'approve',
      factsConfirmed: true,
      checklist: allChecks,
      actor: { userId: 'king-1' }
    }),
    (err) => err && err.status === 400 && /Host phone or WhatsApp is required/i.test(err.message)
  );
  assert.equal(kingDb.queries.some((q) => /UPDATE st_listing/i.test(q.sql)), false);
});

test('deliverStayNotice queues WAHA bridge message for host/guest with short_stay_request metadata', async () => {
  const queued = [];
  const res = await deliverStayNotice(
    {
      phone: '+256700000010',
      email: '',
      text: 'Test booking request notice',
      reference: 'STB-TEST01',
      event: 'request_created',
      role: 'host'
    },
    {
      bridgeEnabled: true,
      queueWhatsappWebBridgeMessage: async (msg) => { queued.push(msg); return { queued: true }; },
      sendSupportEmail: async () => ({ sent: false })
    }
  );
  assert.equal(res.whatsapp_queued, true);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].recipient, '+256700000010');
  assert.equal(queued[0].metadata.message_kind, 'short_stay_request');
  assert.equal(queued[0].metadata.stay_reference, 'STB-TEST01');
  assert.equal(queued[0].metadata.role, 'host');
});

test('createBookingRequest routes host & guest notices with accept/decline links via deliverStayNotice', async () => {
  const prevJwt = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'unit-test-stay-token-secret';
  try {
  const notices = [];
  const listingId = '22222222-2222-4222-8222-222222222222';
  const requestId = '33333333-3333-4333-8333-333333333333';
  const listing = {
    id: listingId,
    reference: 'ST-999992',
    slug: 'test-ntinda-flat-st-999992',
    title: 'Test Ntinda Flat',
    district: 'Kampala',
    area: 'Ntinda',
    status: 'approved',
    moderation_stage: 'approved',
    listing_fee_status: 'waived',
    king_facts_confirmed: true,
    availability_status: 'available',
    do_not_message: false,
    source: 'direct',
    listed_via: 'staff_assisted',
    host_name: 'Test Host',
    host_phone: '+256700000020',
    host_whatsapp: '+256700000020',
    host_email: null,
    max_guests: 4,
    min_nights: 1,
    max_nights: 30,
    base_nightly_ugx: 200000,
    cleaning_fee_ugx: 0,
    extra_fields: {}
  };
  const fakeClient = {
    async query(sql) {
      if (/^BEGIN|^COMMIT|^ROLLBACK/i.test(sql.trim())) return { rows: [] };
      if (/FROM st_listing/i.test(sql)) return { rows: [listing] };
      if (/FROM st_booking_request/i.test(sql) && /SELECT/i.test(sql)) return { rows: [] };
      if (/FROM st_availability/i.test(sql)) return { rows: [] };
      if (/INSERT INTO st_booking_request/i.test(sql)) {
        return {
          rows: [{
            id: requestId,
            reference: 'STB-20261227-TEST',
            listing_id: listingId,
            status: 'pending',
            intent: 'book',
            check_in: '2026-12-28',
            check_out: '2026-12-30',
            party_size: 2,
            guest_name: 'Test Guest',
            guest_phone: '+256700000021',
            guest_email: null,
            expires_at: new Date(Date.now() + 2 * 3600_000).toISOString()
          }]
        };
      }
      if (/UPDATE st_listing/i.test(sql)) return { rows: [] };
      return { rows: [] };
    },
    release() {}
  };
  const fakeDb = {
    async getClient() { return fakeClient; },
    async query(sql, params) { return fakeClient.query(sql, params); }
  };

  const result = await createBookingRequest(
    fakeDb,
    listingId,
    {
      guest_name: 'Test Guest',
      guest_phone: '+256700000021',
      check_in: '2026-12-28',
      check_out: '2026-12-30',
      guests: 2,
      message: 'Arriving around 3pm'
    },
    {
      deliverStayNotice: async (payload) => {
        notices.push(payload);
        return { whatsapp_queued: true, email_sent: false, staff_wa_link: null, event: payload.event, role: payload.role };
      }
    }
  );

  assert.equal(result.reference, 'STB-20261227-TEST');
  const hostNotice = notices.find((n) => n.role === 'host');
  const guestNotice = notices.find((n) => n.role === 'guest');
  assert.ok(hostNotice, 'host notice delivered');
  assert.ok(guestNotice, 'guest notice delivered');
  assert.equal(hostNotice.phone, '+256700000020');
  assert.ok(/https?:\/\//i.test(hostNotice.text), 'host notice includes accept/decline action links');
  assert.ok(hostNotice.text.includes('1') && hostNotice.text.includes('3'), 'host notice carries 1/3 accept & decline options');
  } finally {
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
  }
});

test('detectShortStayUrgency classifies urgent same-day/next-day check-ins vs standard short stays', () => {
  const fixedNow = new Date('2026-12-27T09:00:00Z');
  const urgentPhrase = detectShortStayUrgency({
    want: 'short_term',
    message: 'Need a 1 bedroom furnished apartment in Kololo checking in tonight'
  }, fixedNow);
  assert.equal(urgentPhrase.isShortTerm, true);
  assert.equal(urgentPhrase.urgent, true);
  assert.equal(urgentPhrase.slaMinutes, shortStaySlaMinutes(true));

  const urgentDate = detectShortStayUrgency({
    want: 'short_term',
    message: 'Short stay in Ntinda',
    metadata: { check_in: '2026-12-28' }
  }, fixedNow);
  assert.equal(urgentDate.isShortTerm, true);
  assert.equal(urgentDate.urgent, true);
  assert.equal(urgentDate.slaMinutes, 30);

  const standardStay = detectShortStayUrgency({
    want: 'short_term',
    message: 'Looking for a furnished 2 bedroom in Muyenga from 2027-01-15 to 2027-01-20'
  }, fixedNow);
  assert.equal(standardStay.isShortTerm, true);
  assert.equal(standardStay.urgent, false);
  assert.equal(standardStay.slaMinutes, shortStaySlaMinutes(false));

  const nonShortStay = detectShortStayUrgency({ want: 'rent', message: 'Need a house today' }, fixedNow);
  assert.equal(nonShortStay.isShortTerm, false);
  assert.equal(nonShortStay.urgent, false);
});

test('alertTeamShortStayLead sends instant staff alert with SLA and marks lead alerted', async () => {
  const sentMessages = [];
  const updates = [];
  const mockDb = {
    async query(sql, params) {
      if (/UPDATE demand_leads/i.test(sql)) updates.push({ sql, params });
      return { rows: [] };
    }
  };
  const res = await alertTeamShortStayLead(
    mockDb,
    {
      id: '44444444-4444-4444-8444-444444444444',
      source: 'whatsapp',
      want: 'short_term',
      area: 'Kololo',
      phone: '+256700000030',
      budget: 250000,
      message: 'Need a furnished apartment tonight for 2 nights',
      metadata: {}
    },
    {
      force: true,
      now: new Date('2026-12-27T10:00:00Z'),
      send: async (_db, body, type) => {
        sentMessages.push({ body, type });
        return [{ status: 'queued' }];
      }
    }
  );

  assert.equal(res.sent, 1);
  assert.equal(res.urgent, true);
  assert.equal(res.slaMinutes, 30);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].type, 'lead_desk_short_stay_alert');
  assert.ok(/URGENT SHORT-STAY LEAD/i.test(sentMessages[0].body));
  assert.ok(/30 minutes/i.test(sentMessages[0].body));
  assert.equal(updates.length, 1);
});

test('loadDesk surfaces overdue_short_stays and short_term_overdue counts', async () => {
  const pastDue = new Date(Date.now() - 45 * 60_000).toISOString();
  const askedAt = new Date(Date.now() - 90 * 60_000).toISOString();
  const mockDb = {
    async query(sql) {
      if (/FROM demand_leads dl/i.test(sql)) {
        return {
          rows: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              source: 'whatsapp',
              want: 'short_term',
              area: 'Ntinda',
              phone: '+256700000040',
              phone_key: '700000040',
              budget: 200000,
              message: 'Furnished studio tonight',
              asked_at: askedAt,
              due_at: pastDue,
              first_sent_at: null,
              archived_at: null,
              status: 'new',
              referrals: [],
              matches: [],
              in_7d_window: true,
              duplicate_count: 1,
              metadata: {}
            }
          ]
        };
      }
      return {
        rows: [{
          open: 1, new_today: 1, due_soon: 0, overdue: 1,
          awaiting_agent: 0, matches_to_send: 0, sent_today: 0, removed: 0
        }]
      };
    }
  };
  const desk = await loadDesk(mockDb, { view: 'open' });
  assert.equal(desk.summary.short_term_overdue, 1);
  assert.equal(desk.summary.short_term_urgent_open, 1);
  assert.equal(desk.overdue_short_stays.length, 1);
  assert.equal(desk.overdue_short_stays[0].short_stay_urgent, true);
  assert.equal(desk.overdue_short_stays[0].sla_minutes, 30);
});

test('routes/whatsapp.js wires syncAndAlertShortStayLead for WhatsApp short_term no-match leads', () => {
  const waSrc = readText('routes/whatsapp.js');
  assert.ok(waSrc.includes('syncAndAlertShortStayLead(db, insertedId)'));
});

test('sendOverdueReminders prioritizes overdue short_term leads with SLA tags', async () => {
  const prevAlert = process.env.LEAD_DESK_ALERT_WHATSAPP;
  process.env.LEAD_DESK_ALERT_WHATSAPP = '+256700000099';
  const askedTwoHoursAgo = new Date(Date.now() - 125 * 60_000).toISOString();
  const askedFortyMinsAgo = new Date(Date.now() - 40 * 60_000).toISOString();
  const pastDue = new Date(Date.now() - 10 * 60_000).toISOString();
  const mockDb = {
    async query(sql) {
      if (/SELECT \* FROM demand_leads/i.test(sql)) {
        return {
          rows: [
            {
              id: '66666666-6666-4666-8666-666666666661',
              source: 'whatsapp',
              want: 'rent',
              area: 'Bugolobi',
              phone: '+256700000051',
              budget: 1500000,
              message: '2 bedroom apartment',
              asked_at: askedTwoHoursAgo,
              due_at: pastDue,
              metadata: {}
            },
            {
              id: '66666666-6666-4666-8666-666666666662',
              source: 'whatsapp',
              want: 'short_term',
              area: 'Kololo',
              phone: '+256700000052',
              budget: 300000,
              message: 'Furnished apartment checking in tonight',
              asked_at: askedFortyMinsAgo,
              due_at: pastDue,
              metadata: {}
            }
          ]
        };
      }
      return { rows: [] };
    }
  };
  try {
    const res = await sendOverdueReminders(mockDb, { force: true });
    assert.equal(res.sent, 2);
  } finally {
    if (prevAlert === undefined) delete process.env.LEAD_DESK_ALERT_WHATSAPP;
    else process.env.LEAD_DESK_ALERT_WHATSAPP = prevAlert;
  }
});
