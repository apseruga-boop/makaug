'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const {
  inferWantFromText,
  inferDealIntentFromText,
  inferBedroomsFromText,
  scoreLeadListingMatch,
  refreshMatches,
  onListingApproved,
  notifyClientOfMatch,
  notifyAllEligibleMatches,
  markClientContacted,
  loadDesk
} = require('../services/leadDeskService');
const { listReferralAgents } = require('../services/leadReferralService');

const HAS_DB = Boolean(process.env.DATABASE_URL);

test('inferWantFromText resolves rent, sale, land, commercial and student when want is any', () => {
  assert.equal(inferWantFromText('I need a single self contained room around areas of Rubaga, Kabuusu, Ndeeba to LET!', 'any'), 'rent');
  assert.equal(inferWantFromText('Looking for land close to Entebbe for farming', 'any'), 'land');
  assert.equal(inferWantFromText('House for rent as an office in Ntinda', 'any'), 'commercial');
  assert.equal(inferWantFromText('Looking for a 3 bedroom house to buy in Kira', 'any'), 'sale');
  assert.equal(inferWantFromText('Student hostel near Makerere campus', 'any'), 'student');
  assert.equal(inferWantFromText('Hello there', 'any'), 'any');
  assert.equal(inferWantFromText('anything', 'rent'), 'rent');
});

test('scoreLeadListingMatch separates commercial rent from commercial sale', () => {
  const officeRentLead = {
    want: 'commercial',
    area: 'Ntinda',
    budget: null,
    message: 'House for rent as an office · Ntinda',
    asked_at: '2026-12-08T12:00:00Z'
  };
  const bigSaleBuilding = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Commercial building for sale in Ntinda',
    description: 'Bank sale commercial building on quick sale',
    listing_type: 'commercial',
    area: 'Ntinda',
    district: 'Kampala',
    price: 19000000000,
    price_currency: 'UGX',
    price_period: 'once',
    status: 'approved',
    created_at: '2026-12-17T04:00:00Z'
  };
  const officeForRent = {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Commercial office space for rent in Ntinda',
    description: '50 sqm office space per month',
    listing_type: 'commercial',
    area: 'Ntinda',
    district: 'Kampala',
    price: 2000000,
    price_currency: 'UGX',
    price_period: 'month',
    status: 'approved',
    created_at: '2026-10-01T04:00:00Z'
  };
  assert.equal(scoreLeadListingMatch(officeRentLead, bigSaleBuilding), null);
  assert.ok(scoreLeadListingMatch(officeRentLead, officeForRent));
});

test('scoreLeadListingMatch matches existing live stock listed BEFORE request, handles USD/UGX and want=any', () => {
  const lead = {
    want: 'any',
    area: 'Muyenga',
    budget: 800000,
    message: 'I want 1 bedroom house to rent in Muyenga by 800k',
    asked_at: '2026-12-14T20:00:00Z'
  };
  const olderLiveRental = {
    id: '33333333-3333-4333-8333-333333333333',
    title: '1-bedroom house for rent in Muyenga',
    listing_type: 'rent',
    area: 'Muyenga',
    district: 'Kampala',
    price: 760000,
    price_currency: 'UGX',
    price_period: 'month',
    bedrooms: 1,
    status: 'approved',
    created_at: '2026-12-10T10:00:00Z'
  };
  const usdFit = { ...olderLiveRental, price: 200, price_currency: 'USD' };
  const usdTooHigh = { ...olderLiveRental, price: 600, price_currency: 'USD' };
  const wrongCategory = { ...olderLiveRental, listing_type: 'land' };

  assert.ok(scoreLeadListingMatch(lead, olderLiveRental));
  assert.ok(scoreLeadListingMatch(lead, usdFit));
  assert.equal(scoreLeadListingMatch(lead, usdTooHigh), null);
  assert.equal(scoreLeadListingMatch(lead, wrongCategory), null);
});

test('Leads & WhatsApp UI exposes Send to client, Send all new matches, 7d badges and Call/SMS fallback', () => {
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'makaug-app.js'), 'utf8');
  assert.match(appJs, /Send to client/);
  assert.match(appJs, /Send all new matches/);
  assert.match(appJs, /In 7d window/);
  assert.match(appJs, /Outside 7d — call\/SMS/);
  assert.match(appJs, /Copy SMS \/ Call script/);
  assert.match(appJs, /Mark contacted \(call\/SMS\)/);
  assert.match(appJs, /Best fit \(area \+ type\)/);
});

test('DB integration: existing stock, 7d enforcement, auto-notify on approval, and smart agent routing', async (t) => {
  if (!HAS_DB) {
    t.skip('no DATABASE_URL');
    return;
  }
  const db = require('../config/database');
  const run = crypto.randomBytes(3).toString('hex').toUpperCase();
  const area = `Autoville${run}`;
  const pIn = `256794${String(parseInt(run, 16) % 900000 + 100000).slice(0, 6)}`;
  const pOut = `256795${String(parseInt(run, 16) % 900000 + 100000).slice(0, 6)}`;
  const pRentAgent = `256796${String(parseInt(run, 16) % 900000 + 100000).slice(0, 6)}`;
  const pSaleAgent = `256797${String(parseInt(run, 16) % 900000 + 100000).slice(0, 6)}`;
  const pSuspAgent = `256798${String(parseInt(run, 16) % 900000 + 100000).slice(0, 6)}`;

  const created = { agents: [], props: [], leads: [] };
  try {
    const mkAgent = async (name, phone, status, extra = {}) => {
      const r = await db.query(
        `INSERT INTO agents (full_name, phone, whatsapp, status, districts_covered, licence_number, billing_suspended_at)
         VALUES ($1, $2, $2, $3, $4, $5, $6) RETURNING id`,
        [name, phone, status, extra.areas || [], `AUTO-${run}-${phone.slice(-7)}`, extra.suspendedAt || null]
      );
      created.agents.push(r.rows[0].id);
      return r.rows[0].id;
    };
    const rentAgent = await mkAgent(`RentAgent ${run}`, pRentAgent, 'approved', { areas: [area] });
    const saleAgent = await mkAgent(`SaleAgent ${run}`, pSaleAgent, 'approved', { areas: [area] });
    const suspAgent = await mkAgent(`SuspAgent ${run}`, pSuspAgent, 'approved', { areas: [area], suspendedAt: new Date() });

    // Inbound WhatsApp: pIn wrote 2 days ago (in 7d), pOut wrote 12 days ago (outside 7d), rentAgent wrote 1 day ago
    await db.query(
      `INSERT INTO whatsapp_messages (user_phone, direction, message_type, payload, created_at) VALUES
       ($1, 'inbound', 'text', '{}', NOW() - INTERVAL '2 days'),
       ($2, 'inbound', 'text', '{}', NOW() - INTERVAL '12 days'),
       ($3, 'inbound', 'text', '{}', NOW() - INTERVAL '1 day')`,
      [pIn, pOut, pRentAgent]
    );

    // Existing live stock created BEFORE the leads
    const mkProp = async (title, type, price, agentId, ageDays) => {
      const r = await db.query(
        `INSERT INTO properties (title, description, listing_type, area, district, price, price_currency, price_period, status, agent_id, created_at)
         VALUES ($1, $1, $2, $3, 'Kampala', $4, 'UGX', $5, 'approved', $6, NOW() - ($7 || ' days')::interval) RETURNING id`,
        [title, type, area, price, type === 'rent' ? 'month' : 'once', agentId, String(ageDays)]
      );
      created.props.push(r.rows[0].id);
      return r.rows[0].id;
    };
    const existingRent = await mkProp(`Existing 2-bed rent in ${area}`, 'rent', 750000, rentAgent, 15);
    await mkProp(`Existing house for sale in ${area}`, 'sale', 500000000, saleAgent, 15);

    const mkLead = async (phone, want, budget, msg) => {
      const r = await db.query(
        `INSERT INTO demand_leads (source, source_ref, name, phone, phone_key, want, area, budget, message, asked_at, due_at, status)
         VALUES ('whatsapp', $1, 'Test Seeker', $2, RIGHT($2, 9), $3, $4, $5, $6, NOW() - INTERVAL '3 days', NOW() - INTERVAL '1 day', 'new') RETURNING id`,
        [`auto-${run}-${phone}`, phone, want, area, budget, msg]
      );
      created.leads.push(r.rows[0].id);
      return r.rows[0].id;
    };
    const leadIn = await mkLead(pIn, 'any', 800000, `Need a house to rent in ${area} 800k`);
    const leadOut = await mkLead(pOut, 'rent', 800000, `Looking for rent in ${area} 800k`);

    // 1. Existing stock matches even though created 15 days ago
    await refreshMatches(db, { force: true });
    const desk = await loadDesk(db, { view: 'open' });
    const inRow = desk.groups.flatMap((g) => g.leads).find((l) => l.id === leadIn);
    const outRow = desk.groups.flatMap((g) => g.leads).find((l) => l.id === leadOut);
    assert.ok(inRow && inRow.matches.some((m) => m.id === existingRent), 'in-window lead matches existing live stock');
    assert.equal(inRow.in_7d_window, true);
    assert.ok(outRow && outRow.matches.some((m) => m.id === existingRent), 'out-of-window lead matches existing live stock');
    assert.equal(outRow.in_7d_window, false);

    // 2. 7-day enforcement on notifyClientOfMatch
    const waitsMock = async (phone) => String(phone).includes(pOut.slice(-9));
    const blocked = await notifyClientOfMatch(db, { leadId: leadOut, listingId: existingRent, waitsForThem: waitsMock });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data?.outside_7d_window, true);
    assert.ok(blocked.data?.sms_url && blocked.data?.tel_url);
    const outAfterBlocked = (await db.query('SELECT status, client_notified_at FROM demand_leads WHERE id = $1', [leadOut])).rows[0];
    assert.equal(outAfterBlocked.client_notified_at, null, 'outside-7d lead must NOT be marked notified');

    // 3. markClientContacted closes the loop honestly
    const contacted = await markClientContacted(db, { leadId: leadOut, listingId: existingRent, channel: 'sms', actor: 'test' });
    assert.equal(contacted.data.status, 'client_notified');
    assert.equal(contacted.data.metadata.contacted_via, 'sms');

    // 4. Inside-7d notifyAllEligibleMatches sends once and dedupes
    const bulk = await notifyAllEligibleMatches(db, { actor: 'test', waitsForThem: waitsMock });
    assert.ok(bulk.data.sent >= 1);
    const dup = await notifyClientOfMatch(db, { leadId: leadIn, listingId: existingRent, waitsForThem: waitsMock });
    assert.equal(dup.status, 409, 'duplicate send of same listing is refused');

    // 5. Immediate onListingApproved matches and auto-notifies new listing to in-7d lead
    const freshRent = await mkProp(`Brand new 2-bed rent in ${area}`, 'rent', 700000, rentAgent, 0);
    const hookRes = await onListingApproved(db, freshRent, { autoNotify: true, waitsForThem: waitsMock });
    assert.ok(hookRes.matched >= 2);
    assert.equal(hookRes.notified, 1, 'auto-notified only the in-7d lead');
    assert.equal(hookRes.skipped_outside_7d, 1, 'skipped the outside-7d lead');

    // 6. Smart agent routing excludes suspended agent and ranks rent+area+active-7d first
    const agents = await listReferralAgents(db, { area, want: 'rent', budget: 800000, limit: 20 });
    const ids = agents.map((a) => a.id);
    assert.ok(!ids.includes(suspAgent), 'suspended agent excluded');
    const rIdx = ids.indexOf(rentAgent);
    const sIdx = ids.indexOf(saleAgent);
    assert.ok(rIdx >= 0 && sIdx >= 0 && rIdx < sIdx, 'rent+active agent ranked above sale-only agent');
    assert.equal(agents[rIdx].match, true);
    assert.equal(agents[sIdx].match, false, 'sale-only agent not marked as rent match');
    assert.match(agents[rIdx].match_summary, /Rent/i);
    assert.match(agents[sIdx].match_summary, /Sale only/i);
  } finally {
    if (created.leads.length) await db.query('DELETE FROM demand_leads WHERE id = ANY($1::uuid[])', [created.leads]).catch(() => {});
    if (created.props.length) await db.query('DELETE FROM properties WHERE id = ANY($1::uuid[])', [created.props]).catch(() => {});
    if (created.agents.length) await db.query('DELETE FROM agents WHERE id = ANY($1::uuid[])', [created.agents]).catch(() => {});
    await db.query('DELETE FROM whatsapp_messages WHERE user_phone = ANY($1::text[])', [[pIn, pOut, pRentAgent]]).catch(() => {});
    await db.query('DELETE FROM outbound_message_queue WHERE RIGHT(user_phone, 9) = ANY($1::text[])', [[pIn.slice(-9), pOut.slice(-9)]]).catch(() => {});
    await db.pool.end().catch(() => {});
  }
});
